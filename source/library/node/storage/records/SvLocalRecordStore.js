"use strict";

/**
 * @module library.node.storage.records
 * @class SvLocalRecordStore
 * @extends ProtoClass
 * @classdesc The local record store: SvRecordStoreProtocol over one
 * SvPersistentAtomicMap (IndexedDB in the browser, LevelDB under Node) — the
 * mirror side of the Record Store plan. It holds the rows of many pools in one
 * database; a row's key is `poolId + separator + objectId`, so a pool's rows are
 * one key-prefix range and the root row is the key `[X, X]`. The map is loaded
 * whole at open (as today's pool map is), so reads are in-memory scans; the
 * write side batches into the map's transactions.
 *
 * Settings (`homePoolId`) live in the same map under a reserved prefix that no
 * pool id can produce.
 *
 * A mirror has no commit protocol: `asyncCommit` refuses. The cloud protocol is
 * exercised against SvMemoryRecordStore (and later the cloud backings).
 */
(class SvLocalRecordStore extends ProtoClass {

    static keySeparator () {
        return "\u0001"; // a control character no pool or object id contains
    }

    static settingsPrefix () {
        return "settings" + this.keySeparator();
    }

    static rowKeyFor (poolId, objectId) {
        return poolId + this.keySeparator() + objectId;
    }

    initPrototypeSlots () {
        {
            const slot = this.newSlot("name", "records");
            slot.setSlotType("String");
            slot.setDescription("the database name");
        }
        {
            const slot = this.newSlot("kvMap", null);
            slot.setSlotType("SvAtomicMap");
            slot.setDescription("row key → row JSON string; a settings key → its value string");
        }
        {
            const slot = this.newSlot("pools", null);
            slot.setSlotType("Map");
            slot.setDescription("poolId → the open SvObjectPool over this store's rows");
        }
        {
            const slot = this.newSlot("textBlobs", null);
            slot.setSlotType("Map");
            slot.setDescription("hash → text of every spilled BlobString the open pools refer to (filled at open, before materialization)");
        }
        {
            const slot = this.newSlot("textHashes", null);
            slot.setSlotType("Map");
            slot.setDescription("text → hash, the reverse of textBlobs: a save names a spilled string it already knows without hashing it again");
        }
        {
            const slot = this.newSlot("homePool", null);
            slot.setSlotType("SvObjectPool");
            slot.setAllowsNullValue(true);
            slot.setDescription("the pool whose root is the app's model; child pools share its blob pool");
        }
        {
            const slot = this.newSlot("blobPool", null);
            slot.setSlotType("SvBlobPool");
            slot.setAllowsNullValue(true);
            slot.setDescription("the blob pool this store's pools share when it has no home pool (an in-memory cache of cloud pools uses the app's)");
        }
        {
            const slot = this.newSlot("outlivesItsPools", false);
            slot.setSlotType("Boolean");
            slot.setDescription("true for a store no pool owns — an in-memory cache of cloud pools, opened and closed one by one: closing a pool never closes it");
        }
    }

    initPrototype () {
        this.addProtocol(SvRecordStoreProtocol);
    }

    init () {
        super.init();
        this.setKvMap(SvPersistentAtomicMap.clone());
        this.setPools(new Map());
        this.setTextBlobs(new Map());
        this.setTextHashes(new Map());
        return this;
    }

    /**
     * @description Caches a spilled string under its hash, both ways (the
     * same string in both maps, so the reverse costs no copy).
     * @param {String} hash
     * @param {String} text
     * @category Text Blobs
     */
    cacheTextBlob (hash, text) {
        this.textBlobs().set(hash, text);
        this.textHashes().set(text, hash);
        return this;
    }

    // --- pools over this store ---

    registerPool (pool) {
        this.pools().set(pool.poolId(), pool);
        return this;
    }

    forgetPool (poolId) {
        this.pools().delete(poolId);
        return this;
    }

    /**
     * @description The open pool for an id, opening it when its rows are here;
     * null when the store has no such pool.
     * @category Pools
     */
    poolForId (poolId) {
        if (this.pools().has(poolId)) {
            return this.pools().get(poolId);
        }
        if (!this.rootRowForPool(poolId)) {
            return null;
        }
        return this.openPoolWithId(poolId);
    }

    openPoolWithId (poolId) {
        const row = this.rootRowForPool(poolId);
        const pool = this.newPoolWithId(poolId);
        pool.setIsReplica(this.isReplicaPoolId(poolId)); // before anything loads: a replica loads replica classes
        if (row) {
            pool.setParentNodeId(row.parentId);
            pool.setOrderKey(row.orderKey);
            pool.setOwnerUid(row.ownerUid);
        }
        pool.openSync();
        if (this.inSyncVersionOfPool(poolId) !== null) {
            // its rows are what the cloud holds at its version: the next commit
            // sends only what changes from here (and what a collect sweeps).
            // Without this a pool opened from disk had no snapshot, and its
            // first commit sent every record. Interim: Plans/Record Store, the
            // persistent outbox, replaces the in-memory snapshot.
            pool.updateLastSyncedSnapshot();
        }
        return pool;
    }

    /**
     * @description The cloud version a stored pool's rows hold, when they hold no
     * unsent edit: its root row has a cloud version, and its sync stamps
     * (SvSyncableJsonGroup cloudLastModified / localLastModified, on the root
     * record) show no edit since the last sync. Null when the store has no such
     * pool, it never reached the cloud, or it may hold unsent edits.
     * @param {String} poolId
     * @returns {Number|null}
     * @category Pools
     */
    inSyncVersionOfPool (poolId) {
        const root = this.rootRowForPool(poolId);
        if (!root || !Number.isInteger(root.version) || root.version <= 0) {
            return null;
        }
        const entries = SvLocalRecordStore.entriesOfPayload(root.payloadJson);
        const cloud = entries.get("cloudLastModified");
        const local = entries.get("localLastModified");
        const inSync = Number.isFinite(cloud) && !(Number.isFinite(local) && local > cloud);
        return inSync ? root.version : null;
    }

    /**
     * @description A stored record's entries by name ({ type, entries } payload).
     * @param {String} payloadJson
     * @returns {Map}
     * @category Pools
     */
    static entriesOfPayload (payloadJson) {
        try {
            const record = JSON.parse(payloadJson);
            return new Map(Array.isArray(record && record.entries) ? record.entries : []);
        } catch {
            return new Map();
        }
    }

    newChildPool (poolId, parentNodeId, orderKey) {
        const pool = this.newPoolWithId(poolId);
        pool.setParentNodeId(parentNodeId);
        pool.setOrderKey(orderKey);
        if (this.homePool()) {
            pool.setOwnerUid(this.homePool().ownerUid());
        }
        pool.openSync();
        return pool;
    }

    newPoolWithId (poolId) {
        const pool = SvObjectPool.clone();
        pool.setRecordStore(this);
        pool.setPoolId(poolId);
        pool.setName(this.name());
        const blobPool = this.homePool() ? this.homePool().blobPool() : this.blobPool();
        if (blobPool) {
            pool.setBlobPool(blobPool);
        }
        this.registerPool(pool);
        return pool;
    }

    /**
     * @description Root rows of the pools placed under any of the given node ids
     * — the children of a folder, for a deletion cascade.
     * @category Pools
     */
    childPoolRootRows (nodeIdSet) {
        return this.allRows().filter(row => SvRecordRow.isRoot(row) && row.parentId !== null && nodeIdSet.has(row.parentId));
    }

    /**
     * @description Replaces a pool's rows with rows read from a cloud backing
     * (asyncOpen's `{ root, records }`): server-owned columns arrive with them
     * and are kept as the mirror. Opens the pool and reads its root.
     * @category Import
     */
    async asyncImportOpenedPool (opened, localPoolId = null, options = {}) {
        // a cloud pool id is scoped ("<scope>:<local>"); locally the pool keeps its own id
        const poolId = localPoolId || SvRecordRow.localPoolId(opened.root.poolId);
        this.closeLivePool(poolId);
        await this.asyncDeletePool(poolId);
        if (options.isReplica === true) {
            await this.asyncMarkReplicaPool(poolId, true);
        }
        const rows = [opened.root].concat(opened.records).map(row => this.localRowFromCloudRow(Object.assign({}, row, { poolId: poolId })));
        await this.asyncPut(rows);
        return this.asyncOpenImportedPool(poolId, rows, options);
    }

    /**
     * @description Brings a pool stored here up to a cloud backing's version by
     * the changes since the version stored here (asyncReadChanges'
     * `{ rows, tombstones, version }`): changed rows replace theirs, tombstoned
     * rows go, and the root takes the cloud's version (a commit that doesn't
     * rewrite the root advances only its version, so the root may not be among
     * the rows). The caller vouches that the stored rows are the cloud's as of
     * the stored version — no unsent local edits. Opens the pool and reads its root.
     * @param {Object} changes - asyncReadChanges' answer (not reloadRequired)
     * @param {String} poolId - the pool's local id
     * @returns {Promise<SvObjectPool>}
     * @category Import
     */
    async asyncImportPoolChanges (changes, poolId) {
        this.closeLivePool(poolId);
        const rows = changes.rows.map(row => this.localRowFromCloudRow(Object.assign({}, row, { poolId: poolId })));
        const root = rows.find(row => SvRecordRow.isRoot(row)) || this.rootRowForPool(poolId);
        root.version = changes.version;
        await this.asyncPut(rows.includes(root) ? rows : rows.concat([root]));
        await this.asyncDelete(changes.tombstones.map(key => ({ poolId: poolId, objectId: key.objectId })));
        return this.asyncOpenImportedPool(poolId, rows);
    }

    /**
     * @description Closes and forgets a pool open on rows about to be replaced.
     * @param {String} poolId
     * @category Import
     */
    closeLivePool (poolId) {
        const live = this.pools().get(poolId);
        if (live) {
            live.close();
            this.forgetPool(poolId);
        }
    }

    /**
     * @description Opens a pool whose rows were just imported from the cloud:
     * what it holds is what the cloud holds (its synced snapshot), the text
     * blobs the new rows spilled are fetched, and its root is read.
     * @param {String} poolId
     * @param {Array<Object>} importedRows - the rows written by the import
     * @returns {Promise<SvObjectPool>}
     * @category Import
     */
    async asyncOpenImportedPool (poolId, importedRows, options = {}) {
        const pool = this.openPoolWithId(poolId); // a replica (asyncMarkReplicaPool) opens as one
        pool.setLastSyncedSnapshot(Object.assign({}, pool.asJson()));
        await pool.asyncPrefetchTextBlobsForRows(importedRows);
        pool.readRootObject();
        return pool;
    }

    /**
     * @description The local row is the cloud row minus the columns a client
     * never reads (Plans/Record Store §3).
     * @category Import
     */
    localRowFromCloudRow (row) {
        return SvRecordRow.newRow({
            poolId: row.poolId,
            objectId: row.objectId,
            parentId: row.parentId === undefined ? null : row.parentId,
            orderKey: row.orderKey === undefined ? null : row.orderKey,
            ownerUid: row.ownerUid === undefined ? null : row.ownerUid,
            version: row.version === undefined ? null : row.version,
            modifiedVersion: row.modifiedVersion || 0,
            isDeleted: !!row.isDeleted,
            payloadJson: row.isDeleted ? null : row.payloadJson
        });
    }

    /**
     * @description Use a plain in-memory atomic map instead of a persistent one
     * (tests, the cloud-import staging area).
     * @category Setup
     */
    useMemoryMap () {
        this.setKvMap(ideal.SvAtomicMap.clone());
        return this;
    }

    // --- open / close ---

    async asyncOpenStore () {
        const map = this.kvMap();
        if (map.setName) {
            map.setName(this.name());
        }
        await map.promiseOpen();
        return this;
    }

    isOpen () {
        return this.kvMap().isOpen();
    }

    close () {
        this.kvMap().close();
        return this;
    }

    async asyncClear () {
        await this.kvMap().promiseBegin();
        this.kvMap().clear();
        await this.kvMap().promiseCommit();
        return this;
    }

    supportsCommitProtocol () {
        return false;
    }

    // --- read side ---

    async asyncOpen (poolId) {
        const root = this.rootRowForPool(poolId);
        if (!root) {
            return null;
        }
        const records = this.liveRowsForPool(poolId).filter(row => !SvRecordRow.isRoot(row));
        return { root: root, records: records, version: root.version, state: "ready" };
    }

    async asyncChildren (nodeId, range = {}) {
        let children = this.allRows().filter(row => row.parentId === nodeId && !row.isDeleted);
        children.sort((a, b) => SvRecordRow.compareChildren(a, b));
        if (!Type.isNullOrUndefined(range.after)) {
            children = children.filter(row => row.orderKey > range.after);
        }
        if (Number.isInteger(range.limit)) {
            children = children.slice(0, range.limit);
        }
        return children;
    }

    async asyncReadChanges (poolId, sinceVersion) {
        const root = this.rootRowForPool(poolId);
        if (!root) {
            return null;
        }
        const changed = this.rowsForPool(poolId).filter(row => row.modifiedVersion > sinceVersion);
        return {
            rows: changed.filter(row => !row.isDeleted),
            tombstones: changed.filter(row => row.isDeleted).map(row => ({ poolId: row.poolId, objectId: row.objectId })),
            version: root.version,
            reloadRequired: false
        };
    }

    async asyncResolveFar (poolId) {
        return this.asyncOpen(poolId);
    }

    // --- mirror writes ---

    async asyncPut (rows) {
        rows.forEach(row => SvRecordRow.assertValid(row)); // all or nothing
        await this.kvMap().promiseBegin();
        rows.forEach(row => this.kvMap().atPut(SvLocalRecordStore.rowKeyFor(row.poolId, row.objectId), JSON.stringify(row)));
        await this.kvMap().promiseCommit();
    }

    async asyncDelete (keys) {
        await this.kvMap().promiseBegin();
        keys.forEach(key => this.kvMap().removeKey(SvLocalRecordStore.rowKeyFor(key.poolId, key.objectId)));
        await this.kvMap().promiseCommit();
    }

    async asyncDeletePool (poolId) {
        const keys = this.rowsForPool(poolId).map(row => ({ poolId: row.poolId, objectId: row.objectId }));
        await this.asyncBeginBatch();
        keys.forEach(key => this.deleteRowInBatch(key.poolId, key.objectId));
        this.forgetUnansweredCommitsInBatch(poolId);
        await this.asyncCommitBatch();
        if (this.isReplicaPoolId(poolId)) {
            await this.asyncMarkReplicaPool(poolId, false);
        }
        return keys.length;
    }

    // --- replica pools (SvObjectPool_replica) ---

    /**
     * @description Whether a stored pool is a replica — a read-only copy of a
     * hosted document's projection — so it opens as one after a reload.
     * @param {String} poolId
     * @returns {Boolean}
     * @category Replicas
     */
    isReplicaPoolId (poolId) {
        const ids = this.settingAt("replicaPoolIds");
        return Array.isArray(ids) && ids.includes(poolId);
    }

    async asyncMarkReplicaPool (poolId, isReplica) {
        const ids = new Set(this.settingAt("replicaPoolIds") || []);
        if (isReplica) {
            ids.add(poolId);
        } else {
            ids.delete(poolId);
        }
        await this.asyncSetSetting("replicaPoolIds", [...ids]);
        return this;
    }

    async asyncCommit (commit) {
        void commit;
        return { status: "refused", reason: "the local store is a mirror; commits go to the cloud" };
    }

    // --- synchronous reads for the pool layer (the map is in memory once open) ---

    rowForKey (poolId, objectId) {
        const json = this.kvMap().at(SvLocalRecordStore.rowKeyFor(poolId, objectId));
        return Type.isString(json) ? JSON.parse(json) : undefined;
    }

    hasRow (poolId, objectId) {
        return this.kvMap().hasKey(SvLocalRecordStore.rowKeyFor(poolId, objectId));
    }

    rowsForPool (poolId) {
        const prefix = poolId + SvLocalRecordStore.keySeparator();
        const rows = [];
        const map = this.kvMap();
        map.keysArray().forEach((key) => { // keysArray/at are allowed inside a batch; forEachKV is not
            if (key.startsWith(prefix)) {
                rows.push(JSON.parse(map.at(key)));
            }
        });
        return rows;
    }

    liveRowsForPool (poolId) {
        return this.rowsForPool(poolId).filter(row => !row.isDeleted);
    }

    rootRowForPool (poolId) {
        const root = this.rowForKey(poolId, poolId);
        return (root && !root.isDeleted) ? root : null;
    }

    allRows () {
        const rows = [];
        const settingsPrefix = SvLocalRecordStore.settingsPrefix();
        const map = this.kvMap();
        map.keysArray().forEach((key) => {
            if (!key.startsWith(settingsPrefix)) {
                rows.push(JSON.parse(map.at(key)));
            }
        });
        return rows;
    }

    poolIds () {
        const ids = new Set();
        const separator = SvLocalRecordStore.keySeparator();
        const settingsPrefix = SvLocalRecordStore.settingsPrefix();
        this.kvMap().keysArray().forEach((key) => {
            if (!key.startsWith(settingsPrefix)) {
                ids.add(key.slice(0, key.indexOf(separator)));
            }
        });
        return ids;
    }

    rowCount () {
        return this.allRows().length;
    }

    // --- windowed collections (Plans/Record Store §6) ---

    /**
     * @description The rows placed under a node of the same pool, newest first
     * before `beforeKey` (or from the end when null), at most `limit`, returned in
     * ascending order.
     * @category Windowed
     */
    windowedRowsForNode (poolId, nodeId, beforeKey, limit) {
        let rows = this.rowsForPool(poolId).filter(row => row.parentId === nodeId && !row.isDeleted);
        if (!Type.isNullOrUndefined(beforeKey)) {
            rows = rows.filter(row => row.orderKey < beforeKey);
        }
        rows.sort((a, b) => SvRecordRow.compareChildren(a, b));
        if (Number.isInteger(limit) && rows.length > limit) {
            rows = rows.slice(rows.length - limit);
        }
        return rows;
    }

    orderKeysForNode (poolId, nodeId) {
        const keys = new Map();
        this.rowsForPool(poolId).forEach((row) => {
            if (row.parentId === nodeId && !row.isDeleted && row.orderKey) {
                keys.set(row.objectId, row.orderKey);
            }
        });
        return keys;
    }

    windowedRowCountForNode (poolId, nodeId) {
        return this.rowsForPool(poolId).filter(row => row.parentId === nodeId && !row.isDeleted).length;
    }

    placementsForPool (poolId) {
        const placements = {};
        this.rowsForPool(poolId).forEach((row) => {
            if (row.parentId && !row.isDeleted && row.objectId !== poolId) {
                placements[row.objectId] = [row.parentId, row.orderKey];
            }
        });
        return placements;
    }

    // --- settings ---

    settingAt (name) {
        const value = this.kvMap().at(SvLocalRecordStore.settingsPrefix() + name);
        return Type.isString(value) ? JSON.parse(value) : undefined;
    }

    async asyncSetSetting (name, value) {
        await this.kvMap().promiseBegin();
        this.kvMap().atPut(SvLocalRecordStore.settingsPrefix() + name, JSON.stringify(value));
        await this.kvMap().promiseCommit();
        return this;
    }

    // --- commits sent to the cloud and not answered (SvObjectPool_unansweredCommits) ---

    /**
     * @description Stores that a commit is about to be sent. Commits made on
     * the same version are kept together, as any of them may have landed.
     * @param {String} poolId
     * @param {Object} commit - { requestId, baseVersion }
     * @returns {Promise}
     * @category Unanswered Commits
     */
    async asyncNoteUnansweredCommit (poolId, commit) {
        const requestIds = this.unansweredRequestIds(poolId, commit.baseVersion).concat([commit.requestId]);
        const maxIds = 40;
        if (requestIds.length > maxIds) {
            requestIds.splice(maxIds / 2, 1); // a long time offline: the likely ones are the first, as the connection dropped, and the latest
        }
        await this.asyncSetSetting(this.unansweredCommitsSettingName(poolId), { baseVersion: commit.baseVersion, requestIds: requestIds });
    }

    /**
     * @description The request ids of the commits made on a version of a pool
     * that were sent and not answered as committed, oldest first.
     * @param {String} poolId
     * @param {Number} baseVersion
     * @returns {Array<String>}
     * @category Unanswered Commits
     */
    unansweredRequestIds (poolId, baseVersion) {
        const noted = this.settingAt(this.unansweredCommitsSettingName(poolId));
        return noted && noted.baseVersion === baseVersion ? noted.requestIds : [];
    }

    unansweredCommitsSettingName (poolId) {
        return "unansweredCommits/" + poolId;
    }

    forgetUnansweredCommitsInBatch (poolId) {
        this.kvMap().removeKey(SvLocalRecordStore.settingsPrefix() + this.unansweredCommitsSettingName(poolId));
        return this;
    }

    // --- transactions spanning several writes (the pool's store pass) ---

    async asyncBeginBatch () {
        await this.kvMap().promiseBegin();
    }

    putRowInBatch (row) {
        SvRecordRow.assertValid(row);
        this.kvMap().atPut(SvLocalRecordStore.rowKeyFor(row.poolId, row.objectId), JSON.stringify(row));
        return this;
    }

    deleteRowInBatch (poolId, objectId) {
        this.kvMap().removeKey(SvLocalRecordStore.rowKeyFor(poolId, objectId));
        return this;
    }

    async asyncCommitBatch () {
        await this.kvMap().promiseCommit();
    }

    putSettingInBatch (name, value) {
        this.kvMap().atPut(SvLocalRecordStore.settingsPrefix() + name, JSON.stringify(value));
        return this;
    }

    revertBatch () {
        this.kvMap().revert();
        return this;
    }

}.initThisClass());
