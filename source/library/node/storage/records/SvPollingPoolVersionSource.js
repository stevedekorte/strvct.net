"use strict";

/**
 * @module library.node.storage.records
 */

/**
 * @class SvPollingPoolVersionSource
 * @extends SvPoolVersionSource
 * @classdesc A pool-version source that asks the server: every `intervalMs`
 * it reads the watched pools' root rows (records-roots, 100 pools a call),
 * whose `version` is each pool's version. A failed poll doubles the wait,
 * up to `maxIntervalMs`; a good one restores it. The fallback for a server
 * without "watch".
 */
(class SvPollingPoolVersionSource extends SvPoolVersionSource {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("intervalMs", 5000);
            slot.setSlotType("Number");
            slot.setDescription("the wait between polls while they succeed");
        }
        {
            const slot = this.newSlot("maxIntervalMs", 60000);
            slot.setSlotType("Number");
            slot.setDescription("the longest wait after failed polls");
        }
        {
            const slot = this.newSlot("waitMs", 5000);
            slot.setSlotType("Number");
            slot.setDescription("the wait before the next poll");
        }
        {
            const slot = this.newSlot("pollCount", 0);
            slot.setSlotType("Number");
        }
    }

    didStart () {
        this.setWaitMs(this.intervalMs());
        this.scheduleNextPoll(0);
    }

    didStop () {
        this.clearTimeoutNamed("poll");
    }

    scheduleNextPoll (delayMs) {
        this.addTimeout(() => this.asyncPollAndContinue(), delayMs, "poll");
    }

    async asyncPollAndContinue () {
        await this.asyncPoll();
        if (this.isRunning()) {
            this.scheduleNextPoll(this.waitMs());
        }
    }

    /**
     * @description One poll: each watched pool's version, heard. Callers
     * share a poll in flight.
     * @returns {Promise<Boolean>} whether it succeeded
     * @category Polling
     */
    asyncPoll () {
        return this.inFlightPromiseNamed("poll", () => this.asyncJustPoll());
    }

    async asyncJustPoll () {
        try {
            for (const ids of this.watchedPoolIdBatches()) {
                const rows = await this.cloudStore().asyncRootRows(ids);
                rows.forEach(row => this.hearVersion(row.poolId, row.version));
            }
            this.setPollCount(this.pollCount() + 1);
            this.setWaitMs(this.intervalMs());
            return true;
        } catch (error) {
            this.setWaitMs(Math.min(this.waitMs() * 2, this.maxIntervalMs()));
            console.warn(this.svType() + ": poll failed; next in " + this.waitMs() + "ms:", error.message);
            return false;
        }
    }

    watchedPoolIdBatches () {
        const ids = this.watchedPoolIds();
        const batches = [];
        for (let i = 0; i < ids.length; i += 100) {
            batches.push(ids.slice(i, i + 100));
        }
        return batches;
    }

}.initThisClass());
