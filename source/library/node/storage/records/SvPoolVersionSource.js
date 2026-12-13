"use strict";

/**
 * @module library.node.storage.records
 */

/**
 * @class SvPoolVersionSource
 * @extends ProtoClass
 * @classdesc Tells its delegate when a watched cloud pool is at a newer
 * version than the one held here (Plans/Records Server, Live updates). A
 * notice carries a version, never rows: the delegate pulls the changes since
 * its version, which handles gaps, and authorization stays with that read.
 * So a lost or repeated notice does no harm.
 *
 * Three kinds:
 * - SvPollingPoolVersionSource asks the server (records-roots) on a timer;
 * - SvWatchPoolVersionSource holds the server's records-watch stream open;
 * - this class itself, fed by the app: an app with its own channel (a
 *   message bus) calls `hearVersion(poolId, version)` as notices arrive.
 *
 * `SvPoolVersionSource.asyncForCloudStore(cloud)` picks watch when the server
 * offers it, else polling.
 *
 *     const source = await SvPoolVersionSource.asyncForCloudStore(cloud);
 *     source.setDelegate(follower).watchPool(poolId, version).start();
 */
(class SvPoolVersionSource extends ProtoClass {

    /**
     * @description The source suited to a cloud store's server: its watch
     * when it offers one and the backend can stream it, else polling.
     * @param {SvCloudRecordStore} cloudStore
     * @returns {Promise<SvPoolVersionSource>}
     * @category Making
     */
    static async asyncForCloudStore (cloudStore) {
        await cloudStore.asyncEnsureServerInfo();
        const backend = cloudStore.backend();
        const canWatch = cloudStore.hasFeature("watch") && backend && typeof backend.asyncWatch === "function";
        const kind = canWatch ? SvWatchPoolVersionSource : SvPollingPoolVersionSource;
        return kind.clone().setCloudStore(cloudStore);
    }

    initPrototypeSlots () {
        {
            const slot = this.newSlot("cloudStore", null);
            slot.setSlotType("SvCloudRecordStore");
            slot.setAllowsNullValue(true);
            slot.setDescription("the server asked (unused by a source the app feeds)");
        }
        {
            const slot = this.newSlot("delegate", null);
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
            slot.setDescription("told of newer versions (SvPoolVersionSourceDelegateProtocol)");
        }
        {
            const slot = this.newSlot("heldVersions", null);
            slot.setSlotType("Map");
            slot.setDescription("cloud pool id → the version held here");
        }
        {
            const slot = this.newSlot("isRunning", false);
            slot.setSlotType("Boolean");
        }
    }

    init () {
        super.init();
        this.setHeldVersions(new Map());
        return this;
    }

    delegateProtocol () {
        return SvPoolVersionSourceDelegateProtocol;
    }

    // --- what is watched ---

    /**
     * @description Watches a pool, held here at a version (0 when nothing is held).
     * @param {String} poolId - the cloud pool id
     * @param {Number} heldVersion
     * @returns {SvPoolVersionSource}
     * @category Watching
     */
    watchPool (poolId, heldVersion = 0) {
        const isNew = !this.heldVersions().has(poolId);
        this.heldVersions().set(poolId, heldVersion);
        if (isNew) {
            this.didChangeWatchedPools();
        }
        return this;
    }

    unwatchPool (poolId) {
        if (this.heldVersions().delete(poolId)) {
            this.didChangeWatchedPools();
        }
        return this;
    }

    watchedPoolIds () {
        return Array.from(this.heldVersions().keys());
    }

    isWatching (poolId) {
        return this.heldVersions().has(poolId);
    }

    /**
     * @description The delegate now holds a pool at a version (after pulling
     * its changes, or committing). A lower one than held is ignored.
     * @param {String} poolId
     * @param {Number} version
     * @returns {SvPoolVersionSource}
     * @category Watching
     */
    noteHeldVersion (poolId, version) {
        if (this.isWatching(poolId) && version > this.heldVersions().get(poolId)) {
            this.heldVersions().set(poolId, version);
        }
        return this;
    }

    /**
     * @description Subclasses react to the watched set changing (a watch reconnects).
     * @category Watching
     */
    didChangeWatchedPools () {
    }

    // --- hearing ---

    /**
     * @description A notice: the pool is at this version on the server. The
     * delegate is told when that is newer than the version held.
     * @param {String} poolId
     * @param {Number} version
     * @category Hearing
     */
    hearVersion (poolId, version) {
        if (this.isWatching(poolId) && Number.isInteger(version) && version > this.heldVersions().get(poolId)) {
            this.sendDelegateMessage("onPoolVersionSourceNewerVersion", [this, poolId, version]);
        }
    }

    // --- running ---

    start () {
        if (!this.isRunning()) {
            this.setIsRunning(true);
            this.didStart();
        }
        return this;
    }

    stop () {
        if (this.isRunning()) {
            this.setIsRunning(false);
            this.didStop();
        }
        return this;
    }

    didStart () {
    }

    didStop () {
    }

}.initThisClass());
