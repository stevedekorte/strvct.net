"use strict";

/**
 * The records server's Cloud Spanner storage (Plans/Records Server, step 6),
 * extracted from undreamedof.ai's backing, which now runs on it. It answers
 * the storage calls core/RecordsService.js lists.
 *
 *   Pools     one row per pool: version, scope, owner, placement, root class,
 *             timestamps
 *   Records   one row per record, a tombstone for a deleted one, interleaved
 *             under its pool (a pool's rows are stored together)
 *   BlobRefs  one row per (record, blob hash) its payload names, interleaved
 *             under its record
 *   Receipts  one row per committed request, expiring after a week
 *
 * A commit is one read-write transaction. Spanner allows 80,000 mutations a
 * commit; at about 12 per record row, the core's 6,000 operations fit.
 *
 * Scopes and their members are not kept here: Spanner holds records, and an
 * authorizer decides who may read and write a scope from wherever the app
 * keeps that. (undreamedof.ai keeps it in Firestore.)
 *
 * It needs no dependency of its own: the caller makes the database with
 * @google-cloud/spanner and hands it in, with SCHEMA applied.
 *
 *   const { Spanner } = require("@google-cloud/spanner");
 *   const database = new Spanner({ projectId }).instance(instance).database(name);
 *   const storage = new SpannerRecordsStorage(database);
 *
 * Besides the core's calls, it answers unchecked reads for a server's own
 * tools (admin pages, GC, migrations), which must not be routes: rootRow,
 * scopeRootRowsAll, rootRowsOfClass, forEachRootRow, poolIdsInScopes,
 * poolsReferencingBlobs, isBlobReferenced, recordPayload. Their pools carry
 * createdAt and modifiedAt (ISO strings).
 */

const COMMIT_TIMESTAMP = "spanner.commit_timestamp()"; // Spanner.COMMIT_TIMESTAMP, without requiring the client
const PAGE = 500;

const SCHEMA = [
    `CREATE TABLE Pools (
        pool_id STRING(256) NOT NULL,
        root_object_id STRING(256) NOT NULL,
        scope_id STRING(256) NOT NULL,
        owner_uid STRING(128),
        version INT64 NOT NULL,
        state STRING(32),
        min_delta_version INT64,
        parent_id STRING(256),
        order_key STRING(256),
        is_deleted BOOL NOT NULL,
        root_class STRING(256),
        created_at TIMESTAMP OPTIONS (allow_commit_timestamp = true),
        modified_at TIMESTAMP OPTIONS (allow_commit_timestamp = true),
    ) PRIMARY KEY (pool_id)`,
    `CREATE TABLE Records (
        pool_id STRING(256) NOT NULL,
        object_id STRING(256) NOT NULL,
        modified_version INT64 NOT NULL,
        is_deleted BOOL NOT NULL,
        parent_id STRING(256),
        order_key STRING(256),
        payload_json STRING(MAX),
        modified_at TIMESTAMP OPTIONS (allow_commit_timestamp = true),
    ) PRIMARY KEY (pool_id, object_id),
      INTERLEAVE IN PARENT Pools ON DELETE CASCADE`,
    `CREATE TABLE BlobRefs (
        pool_id STRING(256) NOT NULL,
        object_id STRING(256) NOT NULL,
        blob_hash STRING(128) NOT NULL,
    ) PRIMARY KEY (pool_id, object_id, blob_hash),
      INTERLEAVE IN PARENT Records ON DELETE CASCADE`,
    `CREATE TABLE Receipts (
        pool_id STRING(256) NOT NULL,
        request_id STRING(256) NOT NULL,
        result_json STRING(MAX) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
    ) PRIMARY KEY (pool_id, request_id),
      INTERLEAVE IN PARENT Pools ON DELETE CASCADE,
      ROW DELETION POLICY (OLDER_THAN(expires_at, INTERVAL 0 DAY))`,
    "CREATE INDEX RecordsByVersion ON Records (pool_id, modified_version), INTERLEAVE IN Pools",
    "CREATE INDEX RecordsByParent ON Records (parent_id, order_key, object_id) STORING (is_deleted)",
    "CREATE INDEX PoolsByScope ON Pools (scope_id, state, parent_id, order_key, root_object_id)",
    "CREATE INDEX PoolsByClass ON Pools (root_class)",
    "CREATE INDEX BlobRefsByHash ON BlobRefs (blob_hash)"
];

const RECORD_COLUMNS = "r.pool_id, r.object_id, r.modified_version, r.is_deleted, r.parent_id, r.order_key, r.payload_json";
const POOL_COLUMNS = "p.pool_id AS p_pool_id, p.root_object_id, p.scope_id, p.owner_uid, p.version, p.state, p.min_delta_version,"
    + " p.parent_id AS p_parent_id, p.order_key AS p_order_key, p.root_class, p.created_at, p.modified_at";
const ROOT_JOIN = "FROM Pools p JOIN Records r ON r.pool_id = p.pool_id AND r.object_id = p.root_object_id";
const LIVE_POOL = "p.is_deleted = false AND p.state = 'ready'";

// --- rows to objects ---

const toNumber = value => (value === null || value === undefined ? null : Number(value));
const toIso = value => (value ? new Date(value).toISOString() : null);

function recordOf (row) {
    return {
        poolId: row.pool_id, objectId: row.object_id, modifiedVersion: toNumber(row.modified_version), isDeleted: !!row.is_deleted,
        parentId: row.parent_id || null, orderKey: row.order_key || null, payloadJson: row.payload_json === undefined ? null : row.payload_json
    };
}

/** A pool from a Pools row, or from a joined row's p_ columns. */
function poolOf (row) {
    return {
        poolId: row.p_pool_id || row.pool_id, rootObjectId: row.root_object_id, scopeId: row.scope_id, ownerUid: row.owner_uid || null,
        version: toNumber(row.version), minDeltaVersion: toNumber(row.min_delta_version) || 0,
        parentId: (row.p_parent_id !== undefined ? row.p_parent_id : row.parent_id) || null,
        orderKey: (row.p_order_key !== undefined ? row.p_order_key : row.order_key) || null,
        rootClass: row.root_class || null, state: row.state || "ready",
        createdAt: toIso(row.created_at), modifiedAt: toIso(row.modified_at)
    };
}

const joinedOf = row => ({ record: recordOf(row), pool: poolOf(row) });

/**
 * The calls, on the database or inside one transaction: reads go to
 * `reader` (the database, or the transaction); writes are the transaction's
 * mutations and DML.
 */
class SpannerRecordsAccess {

    constructor (reader) {
        this._reader = reader;
    }

    reader () {
        return this._reader;
    }

    async query (sql, params) {
        const [rows] = await this.reader().run({ sql, params: params || {}, json: true });
        return rows;
    }

    // --- pools and receipts ---

    /** The pool, or null when there is none (or it was marked deleted). */
    async pool (poolId) {
        const rows = await this.query("SELECT * FROM Pools WHERE pool_id = @poolId", { poolId });
        return rows.length && !rows[0].is_deleted ? poolOf(rows[0]) : null;
    }

    async receipt (poolId, requestId) {
        const rows = await this.query("SELECT result_json FROM Receipts WHERE pool_id = @poolId AND request_id = @requestId AND expires_at > CURRENT_TIMESTAMP()", { poolId, requestId });
        return rows.length ? JSON.parse(rows[0].result_json) : null;
    }

    // --- records ---

    async liveRecords (poolId) {
        return (await this.query("SELECT " + RECORD_COLUMNS + " FROM Records r WHERE r.pool_id = @poolId AND r.is_deleted = false", { poolId })).map(recordOf);
    }

    async recordsSince (poolId, version) {
        return (await this.query("SELECT " + RECORD_COLUMNS + " FROM Records@{FORCE_INDEX=RecordsByVersion} r WHERE r.pool_id = @poolId AND r.modified_version > @since", { poolId, since: version })).map(recordOf);
    }

    async rootRows (poolIds) {
        return this.joinedWhere("p.pool_id IN UNNEST(@ids) AND p.is_deleted = false", { ids: poolIds });
    }

    async childRows (parentId, cursor, limit) {
        const params = { parentId };
        let after = "";
        if (cursor.after !== null) {
            params.after = cursor.after;
            after = " AND r.order_key > @after";
            if (cursor.afterObjectId !== null) {
                params.afterObjectId = cursor.afterObjectId;
                after = " AND (r.order_key > @after OR (r.order_key = @after AND r.object_id > @afterObjectId))";
            }
        }
        const rows = await this.query("SELECT " + RECORD_COLUMNS + ", " + POOL_COLUMNS + " FROM Records r JOIN Pools p ON p.pool_id = r.pool_id"
            + " WHERE r.parent_id = @parentId AND r.is_deleted = false" + after + " ORDER BY r.order_key, r.object_id LIMIT " + limit, params);
        return rows.map(joinedOf);
    }

    async scopeRootRows (scopeId, cursor, limit) {
        const params = { scopeId };
        let after = "";
        if (cursor) {
            Object.assign(params, { ap: cursor.afterParentId, ao: cursor.afterOrderKey, aid: cursor.afterObjectId });
            after = " AND (IFNULL(p.parent_id, '') > @ap OR (IFNULL(p.parent_id, '') = @ap AND (IFNULL(p.order_key, '') > @ao"
                + " OR (IFNULL(p.order_key, '') = @ao AND p.root_object_id > @aid))))";
        }
        return this.joinedWhere("p.scope_id = @scopeId AND p.state = 'ready'" + after
            + " ORDER BY IFNULL(p.parent_id, ''), IFNULL(p.order_key, ''), p.root_object_id LIMIT " + limit, params);
    }

    async placedPools (scopeId, parentId) {
        const rows = await this.query("SELECT pool_id, root_object_id FROM Pools WHERE scope_id = @scopeId AND state = 'ready' AND parent_id = @parentId", { scopeId, parentId });
        return rows.map(row => ({ poolId: row.pool_id, rootObjectId: row.root_object_id }));
    }

    /** Root rows joined with their pools, where `condition` (on p and r) holds. */
    async joinedWhere (condition, params) {
        return (await this.query("SELECT " + RECORD_COLUMNS + ", " + POOL_COLUMNS + " " + ROOT_JOIN + " WHERE " + condition, params)).map(joinedOf);
    }

    // --- unchecked reads, for a server's own tools ---

    async rootRow (poolId) {
        const rows = await this.joinedWhere("p.pool_id = @poolId", { poolId });
        return rows.length ? rows[0] : null;
    }

    scopeRootRowsAll (scopeId) {
        return this.joinedWhere("p.scope_id = @scopeId AND p.state = 'ready'", { scopeId });
    }

    rootRowsOfClass (rootClass) {
        return this.joinedWhere("p.root_class = @rootClass", { rootClass });
    }

    /** Calls `fn(joined)` for every live pool's root row, a page at a time. */
    async forEachRootRow (fn) {
        let after = "";
        for (;;) {
            const rows = await this.joinedWhere(LIVE_POOL + " AND p.pool_id > @after ORDER BY p.pool_id LIMIT " + PAGE, { after });
            if (rows.length === 0) return;
            for (const row of rows) await fn(row);
            after = rows[rows.length - 1].pool.poolId;
        }
    }

    async poolIdsInScopes (scopeIds) {
        if (scopeIds.length === 0) return [];
        return (await this.query("SELECT pool_id FROM Pools WHERE scope_id IN UNNEST(@scopeIds)", { scopeIds })).map(row => row.pool_id);
    }

    /** For each hash, the pools with a live record naming it: Map hash → Set of pool ids. */
    async poolsReferencingBlobs (hashes) {
        const byHash = new Map(hashes.map(hash => [hash, new Set()]));
        if (hashes.length === 0) return byHash;
        const rows = await this.query("SELECT blob_hash, pool_id FROM BlobRefs@{FORCE_INDEX=BlobRefsByHash} WHERE blob_hash IN UNNEST(@hashes)", { hashes });
        rows.forEach(row => byHash.get(row.blob_hash).add(row.pool_id));
        return byHash;
    }

    async isBlobReferenced (hash) {
        return (await this.query("SELECT pool_id FROM BlobRefs@{FORCE_INDEX=BlobRefsByHash} WHERE blob_hash = @hash LIMIT 1", { hash })).length > 0;
    }

    async recordPayload (poolId, objectId) {
        const rows = await this.query("SELECT payload_json FROM Records WHERE pool_id = @poolId AND object_id = @objectId AND is_deleted = false", { poolId, objectId });
        return rows.length ? rows[0].payload_json : null;
    }
}

/** The calls inside one read-write transaction: its reads, and the commit's writes. */
class SpannerRecordsTransaction extends SpannerRecordsAccess {

    /** The pool row: the parent row first, as interleaved children need it. */
    putPool (pool) {
        const row = {
            pool_id: pool.poolId, root_object_id: pool.rootObjectId, scope_id: pool.scopeId, owner_uid: pool.ownerUid,
            version: pool.version, state: "ready", min_delta_version: pool.minDeltaVersion || 0, is_deleted: false,
            parent_id: pool.parentId, order_key: pool.orderKey, root_class: pool.rootClass, modified_at: COMMIT_TIMESTAMP
        };
        if (pool.isNew) row.created_at = COMMIT_TIMESTAMP;
        this.reader().upsert("Pools", [row]);
    }

    putRecords (rows) {
        if (rows.length === 0) return;
        this.reader().upsert("Records", rows.map(row => ({
            pool_id: row.poolId, object_id: row.objectId, modified_version: row.modifiedVersion, is_deleted: !!row.isDeleted,
            parent_id: row.parentId, order_key: row.orderKey, payload_json: row.payloadJson, modified_at: COMMIT_TIMESTAMP
        })));
    }

    /** The written records' blob references: the old ones go now (DML), the new ones at commit. */
    async replaceBlobRefs (poolId, objectIds, refs) {
        if (objectIds.length > 0) {
            await this.reader().runUpdate({ sql: "DELETE FROM BlobRefs WHERE pool_id = @poolId AND object_id IN UNNEST(@ids)", params: { poolId, ids: objectIds } });
        }
        if (refs.length > 0) {
            this.reader().upsert("BlobRefs", refs.map(ref => ({ pool_id: poolId, object_id: ref.objectId, blob_hash: ref.hash })));
        }
    }

    putReceipt (poolId, requestId, answer, expiresAt) {
        this.reader().upsert("Receipts", [{ pool_id: poolId, request_id: requestId, result_json: JSON.stringify(answer), expires_at: new Date(expiresAt) }]);
    }
}

class SpannerRecordsStorage {

    /**
     * @param {Object} database - an @google-cloud/spanner Database with SCHEMA applied
     */
    constructor (database) {
        this._database = database;
        this._access = new SpannerRecordsAccess(database);
        this.exposeReads();
    }

    static schema () {
        return SCHEMA.slice();
    }

    database () {
        return this._database;
    }

    access () {
        return this._access;
    }

    backingName () {
        return "spanner";
    }

    /** Each read, on the database outside any transaction. */
    exposeReads () {
        ["pool", "receipt", "liveRecords", "recordsSince", "rootRows", "childRows", "scopeRootRows", "placedPools",
            "rootRow", "scopeRootRowsAll", "rootRowsOfClass", "forEachRootRow", "poolIdsInScopes",
            "poolsReferencingBlobs", "isBlobReferenced", "recordPayload"].forEach((name) => {
            this[name] = (...args) => this.access()[name](...args);
        });
    }

    /**
     * Runs fn(tx) as one read-write transaction: committed when it answers,
     * rolled back (its locks released now, not at its timeout) when it throws.
     * Spanner may run fn again when the transaction aborts.
     */
    transaction (fn) {
        return this.database().runTransactionAsync(async (transaction) => {
            try {
                const answer = await fn(new SpannerRecordsTransaction(transaction));
                await transaction.commit();
                return answer;
            } catch (error) {
                await transaction.rollback().catch(() => {});
                throw error;
            }
        });
    }

    /** Removes a pool: its row, and with it (interleaved) every record, blob reference and receipt. Answers how many records it held. */
    async deletePool (poolId) {
        const counted = await this.access().query("SELECT COUNT(*) AS n FROM Records WHERE pool_id = @poolId", { poolId });
        await this.database().table("Pools").deleteRows([poolId]);
        return toNumber(counted[0] && counted[0].n) || 0;
    }

    /** The database is the caller's; it closes it. */
    close () {
        return Promise.resolve();
    }
}

module.exports = { SpannerRecordsStorage, SPANNER_SCHEMA: SCHEMA };
