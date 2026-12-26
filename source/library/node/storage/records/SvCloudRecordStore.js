"use strict";

/**
 * @module library.node.storage.records
 * @class SvCloudRecordStore
 * @extends ProtoClass
 * @classdesc SvRecordStoreProtocol over the cloud's records-as-documents backing
 * (Plans/Record Store §7a), reached through a backend that answers
 * `callFunction(name, args)`. The app supplies the backend and the server
 * behind it; strvct defines only the protocol below, and is indifferent to
 * the database that stores the records. Reads and the commit protocol only:
 * the cloud is not a mirror, so `asyncPut` and `asyncDelete` refuse; a client
 * writes through `asyncCommit`.
 *
 * Routes (the protocol a server implements; docs/Persistence/Records Protocol
 * is the full statement):
 *   records-info      {} → { protocolVersion, features, limits } — asked once,
 *                     before the first commit; a major version this client does
 *                     not know (knownProtocolVersions) refuses every later call
 *   records-open      { poolId } → { pool: { root, records, version, state } | null }
 *   records-changes   { poolId, sinceVersion } → { changes: { rows, tombstones, version, reloadRequired } | null }
 *   records-children  { parentId, after?, afterObjectId?, limit? } → { rows } (after the row (after, afterObjectId))
 *   records-roots     { poolIds } → { rows } (the pools' root rows: each document's row, unopened)
 *   records-scope-roots { scopeId, afterParentId?, afterOrderKey?, afterObjectId?, limit? } → { rows }
 *                     (every pool root row in a scope, cut down to its row entries,
 *                     ordered by parentId, orderKey, objectId — a folder's children
 *                     are the rows placed under it)
 *   records-commit    { poolId, baseVersion, requestId, writes, deletes, create? } → { status, version }
 *   records-limits    {} → { backing, maxOpsPerCommit, maxBytesPerCommit } — the largest
 *                     commit the backing takes; a larger one is refused. Asked only of
 *                     a server that does not answer records-info (version 1, no features)
 */
(class SvCloudRecordStore extends ProtoClass {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("backend", null);
            slot.setSlotType("Object");
            slot.setDescription("answers callFunction(name, args) against the cloud nodes API");
        }
        {
            const slot = this.newSlot("scopeRootRowsInFlight", null);
            slot.setSlotType("Map");
            slot.setFinalInitProto(Map);
            slot.setDescription("scopeId → the in-flight read of its root rows, shared by concurrent asks");
        }
        {
            const slot = this.newSlot("poolWriteAnswers", null);
            slot.setSlotType("Map");
            slot.setFinalInitProto(Map);
            slot.setDescription("poolId → whether the caller may write it, as the backend last said (with a read, or by a commit's answer)");
        }
        {
            const slot = this.newSlot("scopeWriteAnswers", null);
            slot.setSlotType("Map");
            slot.setFinalInitProto(Map);
            slot.setDescription("scopeId → whether the caller may write it, as the backend last said");
        }
        {
            const slot = this.newSlot("serverInfo", null);
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
            slot.setDescription("the server's { protocolVersion, features, limits }, once asked; null until then");
        }
        {
            const slot = this.newSlot("serverInfoWaitMs", 1500);
            slot.setSlotType("Number");
            slot.setDescription("the longest a commit waits for the server's info before going on with the default limits (the ask carries on)");
        }
        {
            const slot = this.newSlot("hasWarnedOfServerInfo", false);
            slot.setSlotType("Boolean");
            slot.setDescription("whether a failed records-info ask was reported (once per store)");
        }
    }

    // --- the server's info: protocol version, features, limits ---

    /**
     * @description The protocol major versions this client speaks.
     * @returns {Array<Number>}
     * @category Server Info
     */
    knownProtocolVersions () {
        return [1];
    }

    /**
     * @description The server's commit limits, once it has said; else null.
     * @returns {Object|null} { backing, maxOpsPerCommit, maxBytesPerCommit }
     * @category Server Info
     */
    commitLimits () {
        const info = this.serverInfo();
        return info ? info.limits || null : null;
    }

    /**
     * @description Whether the server offers an optional part of the
     * protocol ("watch"). False until it has said.
     * @param {String} featureName
     * @returns {Boolean}
     * @category Server Info
     */
    hasFeature (featureName) {
        const info = this.serverInfo();
        return !!info && Array.isArray(info.features) && info.features.includes(featureName);
    }

    /**
     * @description Whether the server speaks a protocol version this client
     * does not: true only once it has said so.
     * @returns {Boolean}
     * @category Server Info
     */
    hasUnknownProtocolVersion () {
        const info = this.serverInfo();
        return !!info && !this.knownProtocolVersions().includes(info.protocolVersion);
    }

    /**
     * @description The error every call answers once the server has named a
     * protocol version this client does not know.
     * @returns {Error}
     * @category Server Info
     */
    unknownProtocolVersionError () {
        const error = new Error("the records server speaks protocol version " + this.serverInfo().protocolVersion + "; this client knows version " + this.knownProtocolVersions().join(", ") + " (docs/Persistence/Records Protocol)");
        error.code = "unsupported-protocol-version";
        return error;
    }

    /**
     * @description The most operations one commit may carry: the backend's
     * answer, else the default (Spanner's 6,000, which the local backing matches).
     * @returns {Number}
     * @category Write
     */
    maxOpsPerCommit () {
        const limits = this.commitLimits();
        return limits && Number.isInteger(limits.maxOpsPerCommit) ? limits.maxOpsPerCommit : 6000;
    }

    /**
     * @description The payload bytes of a commit's writes, counted against maxBytesPerCommit.
     * @param {Array} writes
     * @returns {Number}
     * @category Write
     */
    static payloadBytes (writes) {
        return writes.reduce((sum, row) => sum + (row.payloadJson ? row.payloadJson.length : 0), 0);
    }

    maxBytesPerCommit () {
        const limits = this.commitLimits();
        return limits && Number.isInteger(limits.maxBytesPerCommit) ? limits.maxBytesPerCommit : 4 * 1024 * 1024;
    }

    /**
     * @description Asks the server for its info; until it answers, or if it
     * cannot, the default limits hold. One ask at a time, shared by every
     * commit, and a commit waits for it at most serverInfoWaitMs: a table
     * worker's first save once sat seven seconds behind asks that never
     * returned (Plans/Session Startup).
     * @category Server Info
     */
    async asyncEnsureServerInfo () {
        if (this.serverInfo()) {
            return;
        }
        let timer = null;
        const wait = new Promise((resolve) => { timer = setTimeout(resolve, this.serverInfoWaitMs()); });
        await Promise.race([this.asyncAskServerInfoOnce(), wait]);
        clearTimeout(timer);
    }

    /**
     * @description The one in-flight ask; a failed one is reported once, and
     * the next commit asks again.
     * @returns {Promise}
     * @category Server Info
     */
    asyncAskServerInfoOnce () {
        return this.inFlightPromiseNamed("serverInfo", () => this.asyncAskServerInfo());
    }

    async asyncAskServerInfo () {
        try {
            const info = await this.asyncFetchServerInfo();
            if (info && Number.isInteger(info.protocolVersion)) {
                this.setServerInfo(info);
            }
        } catch (error) {
            if (!this.hasWarnedOfServerInfo()) {
                this.setHasWarnedOfServerInfo(true);
                console.warn("SvCloudRecordStore: records-info failed; using the default commit limits until it answers:", error && error.message);
            }
        }
    }

    /**
     * @description records-info, or for a server older than it,
     * records-limits read as version 1 with no features.
     * @returns {Promise<Object>} { protocolVersion, features, limits }
     * @category Server Info
     */
    async asyncFetchServerInfo () {
        try {
            return await this.backend().callFunction("records-info", {});
        } catch {
            const limits = await this.backend().callFunction("records-limits", {});
            return { protocolVersion: 1, features: [], limits: limits };
        }
    }

    initPrototype () {
        this.addProtocol(SvRecordStoreProtocol);
    }

    supportsCommitProtocol () {
        return true;
    }

    isOpen () {
        return !!this.backend();
    }

    async call (name, args) {
        assert(this.backend(), "SvCloudRecordStore has no backend");
        if (this.hasUnknownProtocolVersion()) {
            throw this.unknownProtocolVersionError();
        }
        return this.backend().callFunction(name, args);
    }

    // --- read side ---

    async asyncOpen (poolId) {
        const result = await this.call("records-open", { poolId: poolId });
        const pool = result && result.pool ? result.pool : null;
        if (pool) {
            this.noteCallerCanWritePool(poolId, pool.callerCanWrite);
            this.noteCallerCanWriteScope(pool.root && pool.root.scopeId, pool.callerCanWrite);
        }
        return pool;
    }

    // --- whether the caller may write (Plans/Capabilities & Permissions) ---
    // The backend decides who may write and says so with every read, so views
    // offer only the edits a commit would take. Nothing here restates its rule.

    /**
     * @description Whether the caller may write this pool, as the backend last
     * said: with a read of it, or by taking or refusing a commit to it.
     * @param {String} poolId
     * @returns {Boolean|null} null when the backend has not said
     * @category Permissions
     */
    callerCanWritePool (poolId) {
        const answer = this.poolWriteAnswers().get(poolId);
        return Type.isBoolean(answer) ? answer : null;
    }

    /**
     * @description Whether the caller may write records in this scope, as the
     * backend last said with a listing of it or a read of one of its pools.
     * @param {String} scopeId
     * @returns {Boolean|null} null when the backend has not said
     * @category Permissions
     */
    callerCanWriteScope (scopeId) {
        const answer = this.scopeWriteAnswers().get(scopeId);
        return Type.isBoolean(answer) ? answer : null;
    }

    /**
     * @description Records the backend's answer for a pool. Anything but a
     * boolean (a backend that does not say) leaves what is known as it is.
     * @param {String} poolId
     * @param {Boolean} answer
     * @returns {SvCloudRecordStore}
     * @category Permissions
     */
    noteCallerCanWritePool (poolId, answer) {
        if (poolId && Type.isBoolean(answer)) {
            this.poolWriteAnswers().set(poolId, answer);
        }
        return this;
    }

    noteCallerCanWriteScope (scopeId, answer) {
        if (scopeId && Type.isBoolean(answer)) {
            this.scopeWriteAnswers().set(scopeId, answer);
        }
        return this;
    }

    async asyncChildren (nodeId, range = {}) {
        const args = { parentId: nodeId };
        if (!Type.isNullOrUndefined(range.after)) { args.after = range.after; }
        if (!Type.isNullOrUndefined(range.afterObjectId)) { args.afterObjectId = range.afterObjectId; }
        if (Number.isInteger(range.limit)) { args.limit = range.limit; }
        const result = await this.call("records-children", args);
        return (result && result.rows) || [];
    }

    /**
     * @description The root rows of the given pools (readable, live ones) —
     * documents' rows without opening their pools.
     * @param {Array<String>} poolIds
     * @returns {Promise<Array<Object>>}
     * @category Read
     */
    async asyncRootRows (poolIds) {
        const result = await this.call("records-roots", { poolIds: poolIds });
        return (result && result.rows) || [];
    }

    /**
     * @description Every pool root row in a scope — each document's row, cut
     * down to its row entries — read whole, as { rows, isComplete }. Concurrent
     * asks for one scope share one read, so folders listing from the same scope
     * at the same time make one request (Plans/Placed Subnodes §3, Folders).
     * @param {String} scopeId
     * @returns {Promise<{rows: Array<Object>, isComplete: Boolean}>}
     * @category Read
     */
    asyncScopeRootRows (scopeId) {
        const inFlight = this.scopeRootRowsInFlight();
        if (!inFlight.has(scopeId)) {
            inFlight.set(scopeId, this.asyncReadScopeRootRows(scopeId).finally(() => inFlight.delete(scopeId)));
        }
        return inFlight.get(scopeId);
    }

    /**
     * @description One read of a scope's root rows, page by page; incomplete
     * when it stops at maxScopeRootPages.
     * @param {String} scopeId
     * @returns {Promise<{rows: Array<Object>, isComplete: Boolean}>}
     * @category Read
     */
    async asyncReadScopeRootRows (scopeId) {
        const pageSize = 500; // records.js caps a page at 500
        const rows = [];
        let cursor = {};
        for (let page = 0; page < this.maxScopeRootPages(); page++) {
            const result = await this.call("records-scope-roots", Object.assign({ scopeId: scopeId, limit: pageSize }, cursor));
            this.noteCallerCanWriteScope(scopeId, result ? result.callerCanWrite : null);
            const pageRows = (result && result.rows) || [];
            rows.push(...pageRows);
            if (pageRows.length < pageSize) {
                return { rows: rows, isComplete: true };
            }
            const last = pageRows[pageRows.length - 1];
            cursor = { afterParentId: last.parentId, afterOrderKey: last.orderKey, afterObjectId: last.objectId };
        }
        return { rows: rows, isComplete: false };
    }

    maxScopeRootPages () {
        return 40; // 20,000 documents in one scope
    }

    async asyncReadChanges (poolId, sinceVersion) {
        const result = await this.call("records-changes", { poolId: poolId, sinceVersion: sinceVersion });
        const changes = result && result.changes ? result.changes : null;
        this.noteCallerCanWritePool(poolId, changes ? changes.callerCanWrite : null);
        return changes;
    }

    async asyncResolveFar (poolId) {
        return this.asyncOpen(poolId);
    }

    // --- writes ---

    async asyncPut (rows) {
        void rows;
        throw new Error("the cloud record store is not a mirror: write through asyncCommit");
    }

    async asyncDelete (keys) {
        void keys;
        throw new Error("the cloud record store is not a mirror: delete through asyncCommit");
    }

    /**
     * @description The commit protocol. A refusal (invalid argument, permission,
     * precondition) arrives as a thrown error from the backend and is returned as
     * `{ status: "refused", code, reason }` so callers see the three outcomes the
     * protocol names. The code says which refusal it is, and they call for
     * different things: "permission-denied" can never be saved, "unauthenticated"
     * can once the user signs in, and the other two are the client's own bug. `options.finalizeGate` (a promise of a boolean) holds the
     * commit's publication until another commit has landed, and answers
     * `{ status: "aborted" }` when that commit did not.
     * @category Write
     */
    async asyncCommit (commit, options = {}) {
        await this.asyncEnsureServerInfo();
        try {
            const gate = options.finalizeGate || null;
            if (gate && !await gate) {
                return { status: "aborted" };
            }
            const result = await this.call("records-commit", commit);
            this.noteCallerCanWritePool(commit.poolId, result && result.status === "committed" ? true : null);
            return result;
        } catch (error) {
            const code = error && error.code;
            this.noteCallerCanWritePool(commit.poolId, code === "permission-denied" ? false : null);
            if (code === "invalid-argument" || code === "permission-denied" || code === "failed-precondition" || code === "unauthenticated") {
                return { status: "refused", code: code, reason: (error && error.message) || String(code) };
            }
            throw error;
        }
    }

    /**
     * @description Whether an earlier commit of a pool landed: the cloud
     * answers a request id it has a receipt for as it did the first time. Asked
     * by an empty commit on the version the earlier one was made on, once the
     * pool is known to be past it, so it is a conflict when there is no receipt
     * and never writes anything. Throws when the cloud gives neither answer:
     * not knowing is not a no.
     * @param {Object} commit - { poolId, baseVersion }
     * @param {String} requestId - the earlier commit's
     * @returns {Promise<Boolean>}
     * @category Write
     */
    async asyncDidCommitLand (commit, requestId) {
        const answer = await this.asyncCommit({ poolId: commit.poolId, baseVersion: commit.baseVersion, requestId: requestId, writes: [], deletes: [] });
        if (!answer || (answer.status !== "committed" && answer.status !== "conflict")) {
            throw Object.assign(new Error("could not learn whether a commit of " + commit.poolId + " landed: " + (answer && (answer.reason || answer.status))), { code: answer && answer.code });
        }
        return answer.status === "committed";
    }

    /**
     * @description Writes a pool that is only its root row — a folder (Plans/
     * Placed Subnodes §3, folders are one-row pools): creates it (base version
     * 0, in the given scope) or replaces its root row at the version the
     * caller saw. On a conflict it rereads the root's version and tries once
     * more — the row is the caller's whole intent, so the newer version is
     * simply replaced.
     * @param {Object} row - { poolId, objectId, parentId, orderKey, payloadJson }
     * @param {Object} options - { scopeId, baseVersion }
     * @returns {Promise<Object>} the commit's answer
     * @category Write
     */
    async asyncPutRootRow (row, options) {
        const first = await this.asyncCommit(this.rootRowCommit(row, options.scopeId, options.baseVersion || 0));
        if (!first || first.status !== "conflict") {
            return first;
        }
        const current = (await this.asyncRootRows([row.poolId]))[0];
        return this.asyncCommit(this.rootRowCommit(row, options.scopeId, current && Number.isInteger(current.version) ? current.version : 0));
    }

    rootRowCommit (row, scopeId, baseVersion) {
        const commit = {
            poolId: row.poolId,
            baseVersion: baseVersion,
            requestId: Object.newUuid(),
            writes: [{ poolId: row.poolId, objectId: row.objectId, parentId: row.parentId, orderKey: row.orderKey, payloadJson: row.payloadJson }],
            deletes: []
        };
        if (baseVersion === 0) {
            commit.create = { scopeId: scopeId };
        }
        return commit;
    }

}.initThisClass());
