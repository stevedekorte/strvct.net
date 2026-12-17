"use strict";

/**
 * The records protocol's routes over a storage adapter and an authorizer
 * (docs/Persistence/Records Protocol; Plans/Records Server). It knows
 * nothing of HTTP or of any one database: `answer(name, uid, body)` is a
 * route's answer for a verified caller (null when not signed in), and a
 * refusal throws an Error with a protocol code.
 *
 * A storage adapter answers:
 *
 *   transaction (fn)              runs fn(tx) as one transaction; tx answers the
 *                                 reads below and the writes
 *   pool (poolId)                 { poolId, rootObjectId, scopeId, ownerUid, version,
 *                                 minDeltaVersion, parentId, orderKey, rootClass } | null
 *   receipt (poolId, requestId)   a commit's stored answer | null
 *   scopeRole (scopeId, uid), scopeIsPublic (scopeId)
 *   liveRecords (poolId), recordsSince (poolId, version)     record rows
 *   rootRows (poolIds), childRows (parentId, cursor, limit),
 *   scopeRootRows (scopeId, cursor, limit)                   [{ record, pool }]
 *   placedPools (scopeId, parentId)       [{ poolId, rootObjectId }] placed directly under it
 *   deletePool (poolId)                   how many records it held
 *   tx: putPool (pool), putRecords (rows), replaceBlobRefs (poolId, objectIds, refs),
 *       putReceipt (poolId, requestId, answer, expiresAt)
 *   backingName (), close ()
 *
 * putPool's pool has the fields `pool` answers, plus `isNew` when the
 * commit creates it. storage/SqliteRecordsStorage.js and
 * storage/SpannerRecordsStorage.js are the two adapters.
 *
 * A record row is { poolId, objectId, modifiedVersion, isDeleted, parentId,
 * orderKey, payloadJson }.
 *
 * An authorizer (auth/ScopeAuthorizer.js) answers roleOf (uid, scopeId,
 * reader), isPublic (scopeId, reader) and homeScopeOf (uid); `reader` is the
 * transaction when there is one.
 *
 * A notifier (core/InProcessNotifier.js), when given, is told of each pool a
 * commit moves, after the commit lands; with one the server offers the
 * "watch" feature (`openWatch`). A BlobService (core/BlobService.js), when
 * given, adds the blob routes and the "blobs" feature.
 */

const checks = require("./protocolChecks");
const { extractBlobHashes } = require("./blobHashes");
const { fail, localPoolId, isRootRow } = checks;

const PROTOCOL_VERSION = 1;
const PAGE = 500;
const MAX_ROOTS = 100;
const MAX_PLACEMENT_DEPTH = 32;
const RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_WATCHED = 1000;

class RecordsService {

    /**
     * @param {Object} options - { storage, authorizer, notifier?, blobs?: BlobService, limits?: { maxOpsPerCommit, maxBytesPerCommit } }
     */
    constructor (options) {
        this._storage = options.storage;
        this._authorizer = options.authorizer;
        this._notifier = options.notifier || null;
        this._blobs = options.blobs || null;
        this._limits = Object.assign({ backing: options.storage.backingName(), maxOpsPerCommit: 6000, maxBytesPerCommit: 16 * 1024 * 1024 }, options.limits || {});
        if (this._blobs) this._limits.maxBlobBytes = this._blobs.maxBlobBytes();
        this._routes = this.newRoutes();
        if (this._blobs) this._blobs.routes().forEach((route, name) => this._routes.set(name, route));
    }

    storage () {
        return this._storage;
    }

    authorizer () {
        return this._authorizer;
    }

    limits () {
        return this._limits;
    }

    notifier () {
        return this._notifier;
    }

    blobs () {
        return this._blobs;
    }

    features () {
        return [this.notifier() ? "watch" : null, this.blobs() ? "blobs" : null].filter(Boolean);
    }

    newRoutes () {
        return new Map([
            ["records-info", () => this.info()],
            ["records-limits", () => this.limits()],
            ["records-open", (uid, body) => this.open(uid, body)],
            ["records-changes", (uid, body) => this.changes(uid, body)],
            ["records-roots", (uid, body) => this.roots(uid, body)],
            ["records-children", (uid, body) => this.children(uid, body)],
            ["records-scope-roots", (uid, body) => this.scopeRoots(uid, body)],
            ["records-commit", (uid, body) => this.commit(uid, body)],
            ["records-delete-pool", (uid, body) => this.deletePool(uid, body)]
        ]);
    }

    routeNames () {
        return Array.from(this._routes.keys());
    }

    /**
     * A route's answer for a caller.
     * @param {string} name - "records-open", …
     * @param {string|null} uid - the verified caller; null when not signed in
     * @param {Object} body
     * @returns {Promise<Object>}
     */
    async answer (name, uid, body) {
        const route = this._routes.get(name);
        if (!route) fail("not-found", "no records route " + name);
        if (!uid) fail("unauthenticated", "sign in first");
        return route(uid, (body && typeof body === "object") ? body : {});
    }

    info () {
        return { protocolVersion: PROTOCOL_VERSION, features: this.features(), limits: this.limits() };
    }

    // --- authorization ---

    /** The caller's role in a scope; refuses one who may not read it (a public scope's reader has role null). */
    async assertCanRead (uid, scopeId, reader) {
        const role = await this.authorizer().roleOf(uid, scopeId, reader);
        if (role) return role;
        if (await this.authorizer().isPublic(scopeId, reader)) return null;
        fail("permission-denied", "caller may not read scope " + scopeId);
    }

    roleMayWrite (role) {
        return role === "owner" || role === "editor";
    }

    async assertCanWrite (uid, scopeId, reader) {
        if (!this.roleMayWrite(await this.authorizer().roleOf(uid, scopeId, reader))) {
            fail("permission-denied", "caller is not an editor of scope " + scopeId);
        }
    }

    /** The rows of scopes the caller may read, each scope asked once. */
    async readableOnly (uid, joined) {
        const readable = new Map();
        const out = [];
        for (const item of joined) {
            const scopeId = item.pool.scopeId;
            if (!readable.has(scopeId)) {
                readable.set(scopeId, await this.assertCanRead(uid, scopeId).then(() => true, () => false));
            }
            if (readable.get(scopeId)) out.push(item);
        }
        return out;
    }

    // --- rows as the client sees them ---

    clientRow (record, pool) {
        const isRoot = isRootRow(record);
        return {
            poolId: record.poolId, objectId: record.objectId, generationId: "1", scopeId: pool.scopeId,
            parentId: record.parentId || null, orderKey: record.orderKey || null,
            ownerUid: isRoot ? pool.ownerUid || null : null,
            version: isRoot ? pool.version : null,
            state: isRoot ? "ready" : null,
            snapshotJson: null,
            minDeltaVersion: isRoot ? pool.minDeltaVersion || 0 : null,
            modifiedVersion: record.modifiedVersion,
            isDeleted: !!record.isDeleted,
            payloadJson: record.payloadJson === undefined ? null : record.payloadJson
        };
    }

    /** The pool when it exists and the caller may read it, with callerCanWrite; else null. */
    async readablePool (uid, poolId) {
        if (typeof poolId !== "string" || poolId.length === 0) fail("invalid-argument", "poolId is required");
        const pool = await this.storage().pool(poolId);
        if (!pool) return null;
        const role = await this.assertCanRead(uid, pool.scopeId);
        return Object.assign({}, pool, { callerCanWrite: this.roleMayWrite(role) });
    }

    // --- reads ---

    /** records-open: the root row and every live record, or null. */
    async open (uid, { poolId }) {
        const pool = await this.readablePool(uid, poolId);
        if (!pool) return { pool: null };
        const rows = (await this.storage().liveRecords(poolId)).map(record => this.clientRow(record, pool));
        return { pool: { root: rows.find(isRootRow) || null, records: rows.filter(row => !isRootRow(row)), version: pool.version, state: "ready", callerCanWrite: pool.callerCanWrite } };
    }

    /** records-changes: the live rows and tombstones written after sinceVersion. */
    async changes (uid, { poolId, sinceVersion }) {
        if (!Number.isInteger(sinceVersion) || sinceVersion < 0) fail("invalid-argument", "sinceVersion must be a non-negative integer");
        const pool = await this.readablePool(uid, poolId);
        if (!pool) return { changes: null };
        const changed = (await this.storage().recordsSince(poolId, sinceVersion)).map(record => this.clientRow(record, pool));
        return {
            changes: {
                rows: changed.filter(row => !row.isDeleted),
                tombstones: changed.filter(row => row.isDeleted).map(row => ({ poolId: row.poolId, objectId: row.objectId })),
                version: pool.version,
                reloadRequired: sinceVersion < (pool.minDeltaVersion || 0),
                callerCanWrite: pool.callerCanWrite
            }
        };
    }

    /** records-roots: the root rows of chosen pools, where the caller may read. */
    async roots (uid, { poolIds }) {
        if (!Array.isArray(poolIds) || poolIds.length > MAX_ROOTS) fail("invalid-argument", "poolIds must be an array of at most " + MAX_ROOTS + " ids");
        const ids = [...new Set(poolIds.filter(id => typeof id === "string" && id.length > 0))];
        const joined = ids.length ? await this.storage().rootRows(ids) : [];
        return { rows: (await this.readableOnly(uid, joined)).map(item => this.clientRow(item.record, item.pool)) };
    }

    pageLimit (limit) {
        return Math.min(Number.isInteger(limit) && limit > 0 ? limit : PAGE, PAGE);
    }

    /** records-children: the live rows placed under a node, by (orderKey, objectId), after a cursor. */
    async children (uid, { parentId, after, afterObjectId, limit }) {
        if (typeof parentId !== "string" || parentId.length === 0) fail("invalid-argument", "parentId is required");
        const cursor = { after: typeof after === "string" ? after : null, afterObjectId: typeof afterObjectId === "string" ? afterObjectId : null };
        const joined = await this.storage().childRows(parentId, cursor, this.pageLimit(limit));
        return { rows: (await this.readableOnly(uid, joined)).map(item => this.clientRow(item.record, item.pool)) };
    }

    /** records-scope-roots: a scope's root rows, cut to their row entries, by (parentId, orderKey, objectId). */
    async scopeRoots (uid, { scopeId, afterParentId, afterOrderKey, afterObjectId, limit }) {
        if (typeof scopeId !== "string" || scopeId.length === 0) fail("invalid-argument", "scopeId is required");
        const role = await this.assertCanRead(uid, scopeId);
        const cursor = typeof afterObjectId === "string" ? { afterParentId: afterParentId || "", afterOrderKey: afterOrderKey || "", afterObjectId } : null;
        const joined = await this.storage().scopeRootRows(scopeId, cursor, this.pageLimit(limit));
        const rows = joined.map((item) => {
            const row = this.clientRow(item.record, item.pool);
            row.payloadJson = checks.rowPayloadJson(row.payloadJson);
            return row;
        });
        return { rows, callerCanWrite: this.roleMayWrite(role) };
    }

    // --- the commit ---

    /** records-commit: one transaction (receipt, version compare, write check, writes, receipt). */
    async commit (uid, commit) {
        const requestId = commit && commit.requestId;
        if (typeof requestId !== "string" || requestId.length === 0) fail("invalid-argument", "requestId is required");
        const parts = checks.commitParts(commit, this.limits());
        const { answer, moved } = await this.storage().transaction(tx => this.commitIn(tx, uid, parts, requestId));
        this.publishMoved(moved);
        return answer;
    }

    /** One transaction; answers the commit's answer and the pools it moved (none for a retry or a refusal). */
    async commitIn (tx, uid, parts, requestId) {
        const receipt = await tx.receipt(parts[0].poolId, requestId);
        if (receipt) return { answer: receipt, moved: [] }; // a retry gets the first answer
        const plans = [];
        for (const part of parts) plans.push(await this.planPart(tx, uid, part));
        const blocked = plans.find(plan => plan.status !== "ready");
        if (blocked) return { answer: this.commitAnswer(blocked.status, plans), moved: [] };
        for (const plan of plans) await this.applyPart(tx, plan);
        const answer = this.commitAnswer("committed", plans);
        await tx.putReceipt(parts[0].poolId, requestId, answer, new Date(Date.now() + RECEIPT_TTL_MS).toISOString());
        return { answer, moved: plans.map(plan => ({ poolId: plan.part.poolId, scopeId: plan.scopeId, version: plan.version })) };
    }

    /** Tells the notifier of each pool a commit moved, once the commit has landed. */
    publishMoved (moved) {
        if (this.notifier()) moved.forEach(notice => this.notifier().publish(notice));
    }

    /** Reads one pool and checks the commit against it, before anything is written. */
    async planPart (tx, uid, part) {
        const pool = await tx.pool(part.poolId);
        if (pool && pool.version !== part.baseVersion) {
            await this.assertCanWrite(uid, pool.scopeId, tx); // a conflict is told only to an editor
            return { status: "conflict", version: pool.version };
        }
        if (!pool && part.baseVersion !== 0) fail("failed-precondition", "pool " + part.poolId + " does not exist (baseVersion must be 0 to create it)");
        if (!pool && !part.rootWrite) fail("invalid-argument", "creating a pool needs its root record (objectId = the pool's local id) among the writes");
        const scopeId = pool ? pool.scopeId : checks.newPoolScope(part, this.authorizer().homeScopeOf(uid));
        await this.assertCanWrite(uid, scopeId, tx);
        return { status: "ready", part, pool, scopeId, ownerUid: pool ? pool.ownerUid : uid, version: part.baseVersion, nextVersion: part.baseVersion + 1 };
    }

    commitAnswer (status, plans) {
        const answer = { status, version: plans[0].version };
        if (plans.length === 2) answer.projectionVersion = plans[1].version;
        return answer;
    }

    /**
     * A root keeps its placement unless the write sends the field (null
     * unplaces it); any other row is placed only by its own write.
     */
    placementOf (plan, row) {
        if (!isRootRow(row)) return { parentId: row.parentId || null, orderKey: row.parentId ? row.orderKey : null };
        const kept = (name) => (row[name] === undefined ? (plan.pool ? plan.pool[name] : null) : row[name]);
        return { parentId: kept("parentId") || null, orderKey: kept("orderKey") || null };
    }

    async applyPart (tx, plan) {
        const { part, nextVersion } = plan;
        const written = part.writes.map(row => Object.assign({ poolId: part.poolId, objectId: row.objectId, modifiedVersion: nextVersion, isDeleted: false, payloadJson: row.payloadJson }, this.placementOf(plan, row)));
        const tombstones = part.deletes.map(key => ({ poolId: part.poolId, objectId: key.objectId, modifiedVersion: nextVersion, isDeleted: true, parentId: null, orderKey: null, payloadJson: null }));
        await tx.putPool(this.poolAfter(plan, written));
        await tx.putRecords(written.concat(tombstones));
        const refs = [];
        written.forEach(row => extractBlobHashes(row.payloadJson).forEach(hash => refs.push({ objectId: row.objectId, hash })));
        await tx.replaceBlobRefs(part.poolId, written.concat(tombstones).map(row => row.objectId), refs);
        plan.version = nextVersion;
    }

    /** The pool row after the commit: the next version, and the root's placement and class. */
    poolAfter (plan, written) {
        const root = written.find(isRootRow);
        const old = plan.pool || {};
        return {
            poolId: plan.part.poolId, rootObjectId: localPoolId(plan.part.poolId), scopeId: plan.scopeId, ownerUid: plan.ownerUid,
            version: plan.nextVersion, minDeltaVersion: old.minDeltaVersion || 0,
            parentId: root ? root.parentId : old.parentId || null, orderKey: root ? root.orderKey : old.orderKey || null,
            rootClass: root ? checks.recordTypeOf(root.payloadJson) : old.rootClass || null,
            isNew: !plan.pool
        };
    }

    // --- deleting a pool ---

    /** records-delete-pool: the pool and every pool placed beneath it, by an editor of its scope. */
    async deletePool (uid, { poolId }) {
        if (typeof poolId !== "string" || poolId.length === 0) fail("invalid-argument", "poolId is required");
        const pool = await this.storage().pool(poolId);
        if (!pool) return { ok: true, deletedRecords: 0 };
        await this.assertCanWrite(uid, pool.scopeId);
        let deletedRecords = 0;
        for (const id of (await this.poolsPlacedBeneath(pool.scopeId, pool.rootObjectId)).concat([poolId])) {
            deletedRecords += await this.storage().deletePool(id);
        }
        return { ok: true, deletedRecords };
    }

    /** The pools placed beneath a parent id within a scope, at any depth (a folder is a one-row pool); bounded and cycle-safe. */
    async poolsPlacedBeneath (scopeId, parentId) {
        const found = [];
        const seen = new Set();
        let frontier = [parentId];
        for (let depth = 0; frontier.length > 0 && depth < MAX_PLACEMENT_DEPTH; depth++) {
            const next = [];
            for (const id of frontier.filter(id => !seen.has(id))) {
                seen.add(id);
                (await this.storage().placedPools(scopeId, id)).forEach((placed) => {
                    found.push(placed.poolId);
                    next.push(placed.rootObjectId);
                });
            }
            frontier = next;
        }
        return found;
    }

    // --- watching ---

    /**
     * Opens a watch on pools (feature "watch"): answers the current version
     * of each pool the caller may read, and from then on calls
     * `onNotice({ poolId, version })` as commits move them. A pool that does
     * not exist yet answers version 0 and is told of once created in a scope
     * the caller may read; one in a scope it may not read is refused and not
     * watched. Readability is decided once per scope per watch, so a role
     * taken away is noticed at the next watch (notices carry versions only;
     * the reads that follow are checked each time). Deleting a pool sends no
     * notice.
     * @param {string} uid
     * @param {Object} body - { poolIds }
     * @param {Function} onNotice
     * @returns {Promise<{ versions: Object, refused: Array<string>, close: Function }>}
     */
    async openWatch (uid, body, onNotice) {
        if (!this.notifier()) fail("not-found", "this server does not offer records-watch");
        if (!uid) fail("unauthenticated", "sign in first");
        const ids = this.watchedIds(body && body.poolIds);
        const watch = { uid, ids: new Set(ids), readable: new Map(), onNotice };
        const unsubscribe = this.notifier().subscribe(notice => this.tellWatch(watch, notice));
        try {
            const { versions, refused } = await this.watchSnapshot(watch, ids);
            return { versions, refused, close: unsubscribe };
        } catch (error) {
            unsubscribe();
            throw error;
        }
    }

    watchedIds (poolIds) {
        if (!Array.isArray(poolIds) || poolIds.length > MAX_WATCHED) fail("invalid-argument", "poolIds must be an array of at most " + MAX_WATCHED + " ids");
        return [...new Set(poolIds.filter(id => typeof id === "string" && id.length > 0))];
    }

    async watchSnapshot (watch, ids) {
        const versions = {};
        const refused = [];
        for (const poolId of ids) {
            const pool = await this.storage().pool(poolId);
            if (pool && !(await this.watchMayRead(watch, pool.scopeId))) {
                refused.push(poolId);
                watch.ids.delete(poolId);
            } else {
                versions[poolId] = pool ? pool.version : 0;
            }
        }
        return { versions, refused };
    }

    /** Whether the watcher may read a scope, asked once per scope per watch. */
    watchMayRead (watch, scopeId) {
        if (!watch.readable.has(scopeId)) {
            watch.readable.set(scopeId, this.assertCanRead(watch.uid, scopeId).then(() => true, () => false));
        }
        return watch.readable.get(scopeId);
    }

    async tellWatch (watch, notice) {
        if (watch.ids.has(notice.poolId) && await this.watchMayRead(watch, notice.scopeId)) {
            watch.onNotice({ poolId: notice.poolId, version: notice.version });
        }
    }
}

module.exports = { RecordsService, PROTOCOL_VERSION };
