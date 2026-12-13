"use strict";

/**
 * @module library.node.storage.records
 */

/**
 * @class SvWatchPoolVersionSource
 * @extends SvPoolVersionSource
 * @classdesc A pool-version source that holds the server's records-watch
 * stream open (feature "watch") through its cloud store's backend
 * (`asyncWatch`, as SvRecordsHttpBackend streams it). The stream's first
 * event gives every watched pool's version, so each (re)connect heals a gap
 * without the server remembering anything; then each commit's version
 * arrives as it lands.
 *
 * A stream that ends or fails is reopened after `retryMs`, which doubles
 * from `minRetryMs` to `maxRetryMs` and resets once a stream opens. When the
 * watched pools change, the stream is reopened with the new set.
 */
(class SvWatchPoolVersionSource extends SvPoolVersionSource {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("abortController", null);
            slot.setSlotType("AbortController");
            slot.setAllowsNullValue(true);
            slot.setDescription("ends the open stream");
        }
        {
            const slot = this.newSlot("minRetryMs", 1000);
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("maxRetryMs", 30000);
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("retryMs", 1000);
            slot.setSlotType("Number");
            slot.setDescription("the wait before reopening a stream that ended");
        }
        {
            const slot = this.newSlot("isConnected", false);
            slot.setSlotType("Boolean");
            slot.setDescription("a stream is open and has given its versions");
        }
        {
            const slot = this.newSlot("connectionCount", 0);
            slot.setSlotType("Number");
            slot.setDescription("how many streams have opened");
        }
        {
            const slot = this.newSlot("refusedPoolIds", null);
            slot.setSlotType("Array");
            slot.setAllowsNullValue(true);
            slot.setDescription("the watched pools the server refused (not readable) at the last connect");
        }
    }

    didStart () {
        this.setRetryMs(this.minRetryMs());
        this.scheduleConnect(0);
    }

    didStop () {
        this.clearTimeoutNamed("connect");
        this.endStream();
    }

    didChangeWatchedPools () {
        if (this.isRunning()) {
            this.endStream();
            this.scheduleConnect(0); // once, after this turn's changes
        }
    }

    scheduleConnect (delayMs) {
        this.addTimeout(() => this.asyncConnect(), delayMs, "connect");
    }

    endStream () {
        const controller = this.abortController();
        this.setAbortController(null);
        this.setIsConnected(false);
        if (controller) {
            controller.abort();
        }
    }

    // --- one stream ---

    /**
     * @description Opens a stream on the watched pools and reads it until it
     * ends; then, unless it was ended here, reopens it after the retry wait.
     * With nothing watched, it waits for a pool to be watched.
     * @category Watching
     */
    async asyncConnect () {
        const ids = this.watchedPoolIds();
        if (!this.isRunning() || ids.length === 0) {
            return;
        }
        const controller = new AbortController();
        this.setAbortController(controller);
        const failure = await this.asyncReadStream(ids, controller.signal);
        if (this.abortController() === controller) { // the stream ended on its own
            this.endStream();
            this.scheduleRetry(failure);
        }
    }

    async asyncReadStream (ids, signal) {
        try {
            if (this.cloudStore().hasUnknownProtocolVersion()) {
                throw this.cloudStore().unknownProtocolVersionError();
            }
            await this.cloudStore().backend().asyncWatch(ids, (event, data) => this.onStreamEvent(event, data), signal);
            return null;
        } catch (error) {
            return error;
        }
    }

    scheduleRetry (failure) {
        if (failure) {
            console.warn(this.svType() + ": watch failed; reopening in " + this.retryMs() + "ms:", failure.message);
        }
        this.scheduleConnect(this.retryMs());
        this.setRetryMs(Math.min(this.retryMs() * 2, this.maxRetryMs()));
    }

    // --- its events ---

    onStreamEvent (event, data) {
        if (event === "ready") {
            this.onStreamReady(data);
        } else if (event === "version") {
            this.hearVersion(data.poolId, data.version);
        }
    }

    onStreamReady (data) {
        this.setIsConnected(true);
        this.setConnectionCount(this.connectionCount() + 1);
        this.setRetryMs(this.minRetryMs());
        this.setRefusedPoolIds(data.refused || []);
        Object.entries(data.versions || {}).forEach(([poolId, version]) => this.hearVersion(poolId, version));
    }

}.initThisClass());
