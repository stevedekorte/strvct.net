"use strict";

/**
 * The records server's SQLite storage (Plans/Records Server, step 3), on
 * Node's built-in node:sqlite: one file, or ":memory:". It answers the
 * storage calls core/RecordsService.js lists.
 *
 *   pools          one row per pool: version, scope, owner, placement, root class
 *   records        one row per record, a tombstone for a deleted one
 *   blob_refs      one row per (record, blob hash) its payload names
 *   blobs          one row per stored blob: size, type, the scope it was
 *                  uploaded to, and when GC marked it unreferenced
 *   receipts       one row per committed request, kept a week
 *   scope_members  (scope, user, role); scopes: which are public
 *
 * node:sqlite runs each statement synchronously on one connection, so a
 * transaction must not interleave with other requests' statements while it
 * awaits: every call goes through one queue, and a transaction holds it from
 * BEGIN to COMMIT. Its `tx` answers the same calls without queueing.
 */

const { DatabaseSync } = require("node:sqlite");

const SCHEMA = `
    CREATE TABLE IF NOT EXISTS pools (
        pool_id TEXT PRIMARY KEY,
        root_object_id TEXT NOT NULL,
        scope_id TEXT NOT NULL,
        owner_uid TEXT,
        version INTEGER NOT NULL,
        min_delta_version INTEGER NOT NULL DEFAULT 0,
        parent_id TEXT,
        order_key TEXT,
        root_class TEXT,
        created_at TEXT NOT NULL,
        modified_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS records (
        pool_id TEXT NOT NULL REFERENCES pools (pool_id) ON DELETE CASCADE,
        object_id TEXT NOT NULL,
        modified_version INTEGER NOT NULL,
        is_deleted INTEGER NOT NULL,
        parent_id TEXT,
        order_key TEXT,
        payload_json TEXT,
        modified_at TEXT NOT NULL,
        PRIMARY KEY (pool_id, object_id)
    );
    CREATE TABLE IF NOT EXISTS blob_refs (
        pool_id TEXT NOT NULL,
        object_id TEXT NOT NULL,
        blob_hash TEXT NOT NULL,
        PRIMARY KEY (pool_id, object_id, blob_hash),
        FOREIGN KEY (pool_id, object_id) REFERENCES records (pool_id, object_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS receipts (
        pool_id TEXT NOT NULL REFERENCES pools (pool_id) ON DELETE CASCADE,
        request_id TEXT NOT NULL,
        answer_json TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        PRIMARY KEY (pool_id, request_id)
    );
    CREATE TABLE IF NOT EXISTS scope_members (
        scope_id TEXT NOT NULL,
        uid TEXT NOT NULL,
        role TEXT NOT NULL,
        PRIMARY KEY (scope_id, uid)
    );
    CREATE TABLE IF NOT EXISTS blobs (
        hash TEXT PRIMARY KEY,
        bytes INTEGER NOT NULL,
        mime_type TEXT,
        scope_id TEXT,
        created_at TEXT NOT NULL,
        tombstone_at TEXT
    );
    CREATE TABLE IF NOT EXISTS scopes (
        scope_id TEXT PRIMARY KEY,
        visibility TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS records_by_version ON records (pool_id, modified_version);
    CREATE INDEX IF NOT EXISTS records_by_parent ON records (parent_id, order_key, object_id);
    CREATE INDEX IF NOT EXISTS pools_by_scope ON pools (scope_id, parent_id, order_key, root_object_id);
    CREATE INDEX IF NOT EXISTS blob_refs_by_hash ON blob_refs (blob_hash);
    CREATE INDEX IF NOT EXISTS receipts_by_expiry ON receipts (expires_at);
`;

const RECORD_COLUMNS = "r.pool_id, r.object_id, r.modified_version, r.is_deleted, r.parent_id, r.order_key, r.payload_json";
const POOL_COLUMNS = "p.pool_id AS p_pool_id, p.root_object_id, p.scope_id, p.owner_uid, p.version, p.min_delta_version, p.parent_id AS p_parent_id, p.order_key AS p_order_key, p.root_class";
const ROOT_JOIN = "FROM pools p JOIN records r ON r.pool_id = p.pool_id AND r.object_id = p.root_object_id";

// --- rows to objects ---

function recordOf (row) {
    return {
        poolId: row.pool_id, objectId: row.object_id, modifiedVersion: row.modified_version, isDeleted: !!row.is_deleted,
        parentId: row.parent_id, orderKey: row.order_key, payloadJson: row.payload_json
    };
}

/** A pool from a pools row, or from a joined row's p_ columns. */
function poolOf (row) {
    return {
        poolId: row.p_pool_id || row.pool_id, rootObjectId: row.root_object_id, scopeId: row.scope_id, ownerUid: row.owner_uid,
        version: row.version, minDeltaVersion: row.min_delta_version,
        parentId: row.p_parent_id !== undefined ? row.p_parent_id : row.parent_id,
        orderKey: row.p_order_key !== undefined ? row.p_order_key : row.order_key,
        rootClass: row.root_class
    };
}

const joinedOf = row => ({ record: recordOf(row), pool: poolOf(row) });

/** The calls, on one connection; the storage queues them, a transaction's tx does not. */
class SqliteRecordsAccess {

    constructor (db) {
        this._db = db;
    }

    db () {
        return this._db;
    }

    all (sql, ...params) {
        return this.db().prepare(sql).all(...params);
    }

    get (sql, ...params) {
        return this.db().prepare(sql).get(...params);
    }

    run (sql, ...params) {
        return this.db().prepare(sql).run(...params);
    }

    // --- pools, receipts, scopes ---

    pool (poolId) {
        const row = this.get("SELECT * FROM pools WHERE pool_id = ?", poolId);
        return row ? poolOf(row) : null;
    }

    receipt (poolId, requestId) {
        const row = this.get("SELECT answer_json FROM receipts WHERE pool_id = ? AND request_id = ? AND expires_at > ?", poolId, requestId, new Date().toISOString());
        return row ? JSON.parse(row.answer_json) : null;
    }

    scopeRole (scopeId, uid) {
        const row = this.get("SELECT role FROM scope_members WHERE scope_id = ? AND uid = ?", scopeId, uid);
        return row ? row.role : null;
    }

    scopeIsPublic (scopeId) {
        const row = this.get("SELECT visibility FROM scopes WHERE scope_id = ?", scopeId);
        return !!row && row.visibility === "public";
    }

    setScopeRole (scopeId, uid, role) {
        if (role) this.run("INSERT INTO scope_members (scope_id, uid, role) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET role = excluded.role", scopeId, uid, role);
        else this.run("DELETE FROM scope_members WHERE scope_id = ? AND uid = ?", scopeId, uid);
    }

    setScopeVisibility (scopeId, visibility) {
        this.run("INSERT INTO scopes (scope_id, visibility) VALUES (?, ?) ON CONFLICT DO UPDATE SET visibility = excluded.visibility", scopeId, visibility);
    }

    // --- records ---

    liveRecords (poolId) {
        return this.all("SELECT " + RECORD_COLUMNS + " FROM records r WHERE r.pool_id = ? AND r.is_deleted = 0", poolId).map(recordOf);
    }

    recordsSince (poolId, version) {
        return this.all("SELECT " + RECORD_COLUMNS + " FROM records r WHERE r.pool_id = ? AND r.modified_version > ?", poolId, version).map(recordOf);
    }

    rootRows (poolIds) {
        const marks = poolIds.map(() => "?").join(", ");
        return this.all("SELECT " + RECORD_COLUMNS + ", " + POOL_COLUMNS + " " + ROOT_JOIN + " WHERE p.pool_id IN (" + marks + ")", ...poolIds).map(joinedOf);
    }

    childRows (parentId, cursor, limit) {
        let after = "";
        const params = [parentId];
        if (cursor.after !== null) {
            after = cursor.afterObjectId !== null ? " AND (r.order_key > ? OR (r.order_key = ? AND r.object_id > ?))" : " AND r.order_key > ?";
            params.push(...(cursor.afterObjectId !== null ? [cursor.after, cursor.after, cursor.afterObjectId] : [cursor.after]));
        }
        return this.all("SELECT " + RECORD_COLUMNS + ", " + POOL_COLUMNS + " FROM records r JOIN pools p ON p.pool_id = r.pool_id"
            + " WHERE r.parent_id = ? AND r.is_deleted = 0" + after + " ORDER BY r.order_key, r.object_id LIMIT " + limit, ...params).map(joinedOf);
    }

    scopeRootRows (scopeId, cursor, limit) {
        let after = "";
        const params = [scopeId];
        if (cursor) {
            after = " AND (IFNULL(p.parent_id, '') > ? OR (IFNULL(p.parent_id, '') = ? AND (IFNULL(p.order_key, '') > ?"
                + " OR (IFNULL(p.order_key, '') = ? AND p.root_object_id > ?))))";
            params.push(cursor.afterParentId, cursor.afterParentId, cursor.afterOrderKey, cursor.afterOrderKey, cursor.afterObjectId);
        }
        return this.all("SELECT " + RECORD_COLUMNS + ", " + POOL_COLUMNS + " " + ROOT_JOIN + " WHERE p.scope_id = ?" + after
            + " ORDER BY IFNULL(p.parent_id, ''), IFNULL(p.order_key, ''), p.root_object_id LIMIT " + limit, ...params).map(joinedOf);
    }

    placedPools (scopeId, parentId) {
        return this.all("SELECT pool_id, root_object_id FROM pools WHERE scope_id = ? AND parent_id = ?", scopeId, parentId)
            .map(row => ({ poolId: row.pool_id, rootObjectId: row.root_object_id }));
    }

    deletePool (poolId) {
        const counted = this.get("SELECT COUNT(*) AS n FROM records WHERE pool_id = ?", poolId);
        this.run("DELETE FROM pools WHERE pool_id = ?", poolId); // records, blob refs and receipts cascade
        return counted.n;
    }

    // --- blobs ---

    /** The pools with a live record naming a blob. */
    poolsReferencingBlob (hash) {
        return this.all("SELECT DISTINCT pool_id FROM blob_refs WHERE blob_hash = ?", hash).map(row => row.pool_id);
    }

    isBlobReferenced (hash) {
        return !!this.get("SELECT 1 AS found FROM blob_refs WHERE blob_hash = ? LIMIT 1", hash);
    }

    /** A stored blob: { hash, bytes, mimeType, scopeId, createdAt, tombstoneAt } | null. */
    blob (hash) {
        const row = this.get("SELECT * FROM blobs WHERE hash = ?", hash);
        return row ? { hash: row.hash, bytes: row.bytes, mimeType: row.mime_type, scopeId: row.scope_id, createdAt: row.created_at, tombstoneAt: row.tombstone_at } : null;
    }

    /** Which of these hashes are stored. */
    storedBlobHashes (hashes) {
        if (hashes.length === 0) return [];
        return this.all("SELECT hash FROM blobs WHERE hash IN (" + hashes.map(() => "?").join(",") + ")", ...hashes).map(row => row.hash);
    }

    /** Stores a blob's row; answers whether it is new. */
    putBlob (blob) {
        return this.run("INSERT OR IGNORE INTO blobs (hash, bytes, mime_type, scope_id, created_at) VALUES (?, ?, ?, ?, ?)",
            blob.hash, blob.bytes, blob.mimeType || null, blob.scopeId || null, blob.createdAt).changes > 0;
    }

    /** Someone still wants these blobs: GC's marks come off. */
    clearBlobTombstones (hashes) {
        hashes.forEach(hash => this.run("UPDATE blobs SET tombstone_at = NULL WHERE hash = ? AND tombstone_at IS NOT NULL", hash));
    }

    /** Every stored blob, for GC: [{ hash, tombstoneAt, isReferenced }]. */
    blobsForSweep () {
        return this.all("SELECT b.hash, b.tombstone_at, EXISTS (SELECT 1 FROM blob_refs r WHERE r.blob_hash = b.hash) AS referenced FROM blobs b")
            .map(row => ({ hash: row.hash, tombstoneAt: row.tombstone_at, isReferenced: !!row.referenced }));
    }

    setBlobTombstone (hash, tombstoneAt) {
        this.run("UPDATE blobs SET tombstone_at = ? WHERE hash = ?", tombstoneAt, hash);
    }

    deleteBlob (hash) {
        this.run("DELETE FROM blobs WHERE hash = ?", hash);
    }

    // --- writes (inside a transaction) ---

    putPool (pool) {
        const now = new Date().toISOString();
        this.run("INSERT INTO pools (pool_id, root_object_id, scope_id, owner_uid, version, min_delta_version, parent_id, order_key, root_class, created_at, modified_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (pool_id) DO UPDATE SET version = excluded.version, parent_id = excluded.parent_id,"
            + " order_key = excluded.order_key, root_class = excluded.root_class, modified_at = excluded.modified_at",
        pool.poolId, pool.rootObjectId, pool.scopeId, pool.ownerUid, pool.version, pool.minDeltaVersion, pool.parentId, pool.orderKey, pool.rootClass, now, now);
    }

    putRecords (rows) {
        const now = new Date().toISOString();
        const statement = this.db().prepare("INSERT INTO records (pool_id, object_id, modified_version, is_deleted, parent_id, order_key, payload_json, modified_at)"
            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (pool_id, object_id) DO UPDATE SET modified_version = excluded.modified_version,"
            + " is_deleted = excluded.is_deleted, parent_id = excluded.parent_id, order_key = excluded.order_key, payload_json = excluded.payload_json, modified_at = excluded.modified_at");
        rows.forEach(row => statement.run(row.poolId, row.objectId, row.modifiedVersion, row.isDeleted ? 1 : 0, row.parentId, row.orderKey, row.payloadJson, now));
    }

    replaceBlobRefs (poolId, objectIds, refs) {
        const remove = this.db().prepare("DELETE FROM blob_refs WHERE pool_id = ? AND object_id = ?");
        objectIds.forEach(objectId => remove.run(poolId, objectId));
        const insert = this.db().prepare("INSERT OR IGNORE INTO blob_refs (pool_id, object_id, blob_hash) VALUES (?, ?, ?)");
        refs.forEach(ref => insert.run(poolId, ref.objectId, ref.hash));
    }

    putReceipt (poolId, requestId, answer, expiresAt) {
        this.run("DELETE FROM receipts WHERE expires_at <= ?", new Date().toISOString());
        this.run("INSERT OR REPLACE INTO receipts (pool_id, request_id, answer_json, expires_at) VALUES (?, ?, ?, ?)", poolId, requestId, JSON.stringify(answer), expiresAt);
    }
}

class SqliteRecordsStorage {

    /**
     * @param {string} [location] - a file path, or ":memory:" (the default)
     */
    constructor (location = ":memory:") {
        const db = new DatabaseSync(location);
        db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
        db.exec(SCHEMA);
        this._access = new SqliteRecordsAccess(db);
        this._queue = Promise.resolve();
        this.exposeQueuedCalls();
    }

    access () {
        return this._access;
    }

    backingName () {
        return "sqlite";
    }

    /** Runs fn once every call queued before it has finished. */
    queued (fn) {
        const run = this._queue.then(fn);
        this._queue = run.then(() => {}, () => {});
        return run;
    }

    /** Each read and membership call, queued. */
    exposeQueuedCalls () {
        ["pool", "receipt", "scopeRole", "scopeIsPublic", "setScopeRole", "setScopeVisibility", "liveRecords", "recordsSince",
            "rootRows", "childRows", "scopeRootRows", "placedPools", "deletePool", "poolsReferencingBlob",
            "isBlobReferenced", "blob", "storedBlobHashes", "putBlob", "clearBlobTombstones"].forEach((name) => {
            this[name] = (...args) => this.queued(() => this.access()[name](...args));
        });
    }

    /**
     * Runs fn(tx) as one transaction: committed when it answers, rolled back
     * when it throws. Nothing else runs on the connection meanwhile.
     */
    transaction (fn) {
        return this.queued(async () => {
            const db = this.access().db();
            db.exec("BEGIN IMMEDIATE");
            try {
                const answer = await fn(this.access());
                db.exec("COMMIT");
                return answer;
            } catch (error) {
                db.exec("ROLLBACK");
                throw error;
            }
        });
    }

    close () {
        return this.queued(() => this.access().db().close());
    }
}

module.exports = { SqliteRecordsStorage };
