"use strict";

/**
 * @module library.node.storage.base
 */

/**
 * @class SvObjectPool_unansweredCommits
 * @extends SvObjectPool
 * @classdesc Telling this device's own commit from another's. A commit can
 * land in the cloud and its answer never arrive: the page reloads or closes,
 * or the connection drops, while it is in flight. The local copy then stays at
 * the version before it, and the next commit meets a "conflict" with itself.
 * Callers answer a conflict by reloading the cloud's copy, which threw away
 * every edit made since.
 *
 * So a commit's request id is stored before it is sent, with the version it
 * was made on, and forgotten when it is answered as committed. On a conflict
 * the cloud is asked what it answered those requests (it keeps a receipt for
 * each commit that landed, Records Protocol). If one of them made the version
 * it is at now, nobody else has written: the pool takes that version and what
 * the cloud holds as its synced state, and sends what has changed since.
 */
(class SvObjectPool_unansweredCommits extends SvObjectPool {

    /**
     * @description Sends a commit, its request id stored first, so a later
     * page can recognize it if the answer never comes. After one went
     * unanswered the cloud must first answer a small read: with no connection
     * that throws, so hours of retries offline neither pile up request ids
     * that cannot have landed nor send the content over and over.
     * @param {SvCloudRecordStore} cloudStore
     * @param {Object} commit
     * @returns {Promise<Object>} the cloud's answer
     * @category Unanswered Commits
     */
    async asyncSendCommit (cloudStore, commit) {
        const store = this.recordStore();
        if (store.unansweredRequestIds(this.poolId(), commit.baseVersion).length > 0) {
            await cloudStore.asyncRootRows([commit.poolId]);
        }
        await store.asyncNoteUnansweredCommit(this.poolId(), commit);
        return cloudStore.asyncCommit(commit);
    }

    /**
     * @description Whether a conflict is with nobody else's edit to this pool,
     * and it is now settled so the commit can be made again.
     * @param {SvCloudRecordStore} cloudStore
     * @param {Object} conflict - asyncCommitOnce's answer: { version, commit }
     * @param {SvPoolProjection|null} projection
     * @returns {Promise<Boolean>}
     * @category Unanswered Commits
     */
    async asyncSettleOwnConflict (cloudStore, conflict, projection) {
        const isOnlyProjection = !!projection && conflict.version === conflict.commit.baseVersion;
        if (!isOnlyProjection && !await this.asyncAdoptOwnCommit(cloudStore, conflict)) {
            return false;
        }
        if (projection) {
            await this.asyncSyncProjection(cloudStore, projection);
        }
        return true;
    }

    /**
     * @description When the version a commit conflicted with was made by an
     * unanswered commit of this device's, takes that version and what the
     * cloud holds as this pool's synced state. The pool's own records are left
     * as they are: what differs is what this device changed since.
     * @param {SvCloudRecordStore} cloudStore
     * @param {Object} conflict - { version, commit }
     * @returns {Promise<Boolean>} false when another device made it
     * @category Unanswered Commits
     */
    async asyncAdoptOwnCommit (cloudStore, conflict) {
        if (!await this.asyncIsOwnVersion(cloudStore, conflict)) {
            return false;
        }
        const opened = await cloudStore.asyncOpen(conflict.commit.poolId);
        if (!opened || opened.version !== conflict.version) {
            return false; // another device has committed since
        }
        const rows = [opened.root].concat(opened.records);
        await this.mirrorCloudVersion(opened.version, { writes: rows.filter(row => row.modifiedVersion === opened.version) });
        this.setLastSyncedSnapshot(this.snapshotOfCloudRows(rows));
        console.log(this.logPrefix() + "version " + opened.version + " of pool " + this.poolId() + " is this device's own commit, whose answer never arrived");
        return true;
    }

    /**
     * @description Whether one of this device's unanswered commits made the
     * version a commit conflicted with. At most one can have landed: each was
     * made on the same version, and the cloud takes only one.
     * @param {SvCloudRecordStore} cloudStore
     * @param {Object} conflict - { version, commit }
     * @returns {Promise<Boolean>}
     * @category Unanswered Commits
     */
    async asyncIsOwnVersion (cloudStore, conflict) {
        const { requestId, baseVersion } = conflict.commit;
        if (conflict.version !== baseVersion + 1) {
            return false; // more than one commit since: not all of them ours
        }
        const earlierIds = this.recordStore().unansweredRequestIds(this.poolId(), baseVersion).filter(id => id !== requestId);
        for (const id of earlierIds) {
            if (await cloudStore.asyncDidCommitLand(conflict.commit, id)) {
                return true;
            }
        }
        return false;
    }

    /**
     * @description Cloud rows in the shape of a synced snapshot (asJson).
     * @param {Array<Object>} rows - every live row of the pool
     * @returns {Object}
     * @category Unanswered Commits
     */
    snapshotOfCloudRows (rows) {
        const snapshot = {};
        const placements = {};
        rows.forEach((row) => {
            snapshot[row.objectId] = row.payloadJson;
            if (row.parentId && row.objectId !== this.poolId()) {
                placements[row.objectId] = [row.parentId, row.orderKey];
            }
        });
        snapshot[this.rootKey()] = this.poolId();
        snapshot[this.placementsKey()] = JSON.stringify(placements);
        return snapshot;
    }

    /**
     * @description Starts the projection from the rows its cloud copy holds.
     * @param {SvCloudRecordStore} cloudStore
     * @param {SvPoolProjection} projection
     * @returns {Promise}
     * @category Unanswered Commits
     */
    async asyncSyncProjection (cloudStore, projection) {
        const opened = await cloudStore.asyncOpen(projection.cloudPoolId());
        if (opened) {
            projection.markInSyncWith(opened);
        }
    }

    /**
     * @description A commit's answer, always naming a projection version the
     * caller has not been told of, so its replicas hear of one that landed
     * unanswered even when there is nothing newer to send. Its rows are not
     * known here (`writes` and `deletes` are null): replicas read the changes.
     * @param {Object} answer - asyncCommitOnce's
     * @param {SvPoolProjection|null} projection
     * @returns {Object}
     * @category Unanswered Commits
     */
    answerTellingOfProjection (answer, projection) {
        const isTaken = !!answer && (answer.status === "committed" || answer.status === "unchanged");
        if (!isTaken || !projection || projection.version() === projection.toldVersion()) {
            return answer;
        }
        const untold = { version: projection.version(), baseVersion: projection.toldVersion() || 0, writes: null, deletes: null };
        projection.setToldVersion(projection.version());
        return answer.projection ? answer : Object.assign({}, answer, { projection: untold });
    }

}.initThisCategory());
