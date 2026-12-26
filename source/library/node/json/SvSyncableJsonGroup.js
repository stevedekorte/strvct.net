"use strict";

/**
 * @module library.node.json
 * @class SvSyncableJsonGroup
 * @extends JsonGroup
 * @classdesc A SvJsonGroup that supports cloud syncing and lazy loading.
 * Adds fetch state management, sync timestamps, and content source references.
 *
 * IMPORTANT: Only ROOT objects of documents that are synced to cloud should inherit
 * from this class (e.g. an app's session or character document). Child objects within those
 * documents should inherit from SvJsonGroup instead. The sync timestamps and dirty
 * tracking are managed at the document root level, not on every child object.
 *
 * Child objects can check if an ancestor is syncing via isAnySyncingFromCloud(),
 * which walks up the parent chain to find the root's isSyncingFromCloud flag.
 */
(class SvSyncableJsonGroup extends SvJsonGroup {

    initPrototypeSlots () {
        // --- Lazy Fetching Support ---

        {
            /**
             * @member {String} fetchState
             * @description State of content fetching from remote source.
             * Values: "unfetched" | "fetching" | "fetched" | "fetchError"
             * Default is "fetched" for existing objects that don't use lazy loading.
             * @category Fetching
             */
            const slot = this.newSlot("fetchState", "fetched");
            slot.setSlotType("String");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setIsInJsonSchema(false);
        }

        {
            /**
             * @member {SvSyncCollectionSource} contentSource
             * @description Reference to the sync source that can fetch this node's content.
             * @category Fetching
             */
            const slot = this.newSlot("contentSource", null);
            slot.setSlotType("SvSyncCollectionSource");
            slot.setShouldStoreSlot(false);
        }

        // --- Cloud Sync Timestamps ---

        {
            /**
             * @member {Number} cloudLastModified
             * @description Timestamp (ms since epoch) when this item was last synced FROM cloud.
             * Used to compare with manifest to determine if cloud has newer data.
             * @category Sync
             */
            const slot = this.newSlot("cloudLastModified", null);
            slot.setSlotType("Number");
            slot.setShouldStoreSlot(true);
            slot.setIsInCloudRecord(false); // this copy's sync bookkeeping, not content
            slot.setAllowsNullValue(true);
            slot.setIsInJsonSchema(false);
        }

        {
            /**
             * @member {Number} localLastModified
             * @description Timestamp (ms since epoch) when this item was last modified locally.
             * Used to determine if local changes need to be pushed to cloud.
             * @category Sync
             */
            const slot = this.newSlot("localLastModified", null);
            slot.setSlotType("Number");
            slot.setShouldStoreSlot(true);
            slot.setIsInCloudRecord(false); // this copy's sync bookkeeping, not content
            slot.setAllowsNullValue(true);
            slot.setIsInJsonSchema(false);
        }
    }

    // --- Fetch State Helpers ---

    /**
     * @description Checks if content has been fetched.
     * @returns {Boolean}
     * @category Fetching
     */
    isFetched () {
        return this.fetchState() === "fetched";
    }

    /**
     * @description Checks if content has not been fetched yet.
     * @returns {Boolean}
     * @category Fetching
     */
    isUnfetched () {
        return this.fetchState() === "unfetched";
    }

    /**
     * @description Checks if content is currently being fetched.
     * @returns {Boolean}
     * @category Fetching
     */
    isFetching () {
        return this.fetchState() === "fetching";
    }

    /**
     * @description Checks if fetching resulted in an error.
     * @returns {Boolean}
     * @category Fetching
     */
    hasFetchError () {
        return this.fetchState() === "fetchError";
    }

    // --- Cloud Sync Helpers ---

    /**
     * @description Checks if local changes need to be pushed to cloud.
     * @returns {Boolean} True if localLastModified > cloudLastModified
     * @category Sync
     */
    needsCloudSync () {
        const local = this.localLastModified();
        const cloud = this.cloudLastModified();
        if (!cloud) {
            return true; // Not in cloud = needs sync
        }
        if (this.hasPendingEdits()) {
            return true; // an edit not yet flushed (its stamp comes with the flush)
        }
        if (!local) {
            return false; // In cloud, but not locally modified
        }
        return local > cloud;
    }

    /**
     * @description Checks if this item exists in the cloud.
     * @returns {Boolean} True if cloudLastModified is set
     * @category Sync
     */
    existsInCloud () {
        return this.cloudLastModified() !== null;
    }

    /**
     * @description Marks the item as locally modified. Call when content changes.
     * No-op during lazy-slot materialization: loading a stored value back into
     * memory is not a local modification — the cloud already has it (or will
     * compare against the true last edit). Without this guard, the
     * materialization's didUpdateNode bubble stamps the document "locally
     * modified", scheduling a spurious cloud push of an unchanged document and
     * polluting staleness-conflict timestamps.
     * @returns {SvSyncableJsonGroup} This instance
     * @category Sync
     */
    touchLocalModified () {
        if (Slot.isMaterializingAnyLazySlot()) {
            return this;
        }
        // ALWAYS advance past the cloud stamp: needsCloudSync() is a strict
        // local > cloud, so an edit landing in the SAME MILLISECOND as a
        // just-completed sync stamp would read as clean and be silently
        // dropped by dirty-tracking (found by the deletion-propagation e2e:
        // load → edit within one ms → the edit neither saved nor protected
        // the record from pruning).
        const cloud = this.cloudLastModified() || 0;
        // the stamp is bookkeeping, not an edit of its own
        // (past its own last value too: didSyncToCloudAsOf tells by it whether
        // there was an edit since)
        const local = this.localLastModified() || 0;
        SvObjectPool.applyAsNonEdit(() => this.setLocalLastModified(Math.max(Date.now(), cloud + 1, local + 1)));
        return this;
    }

    /**
     * @description Called after successfully syncing TO the cloud.
     * Sets both timestamps to the same value so `needsCloudSync()`
     * (defined as `local > cloud`) reports false right after a sync.
     *
     * Suppresses the `touchLocalModified()` re-entry that would
     * otherwise fire from `didUpdateNode` when these slot setters
     * run — without the suppression, every successful save would
     * leave the model permanently dirty (driving the "Leave site?"
     * prompt loop and continuous auto-save thrashing).
     *
     * @param {Number} [timestamp=Date.now()] - The sync timestamp
     * @returns {SvSyncableJsonGroup} This instance
     * @category Sync
     */
    didSyncToCloud (timestamp = Date.now()) {
        this._suppressLocalModifiedTouch = true;
        try {
            SvObjectPool.applyAsNonEdit(() => {
                this.setCloudLastModified(timestamp);
                this.setLocalLastModified(timestamp);
            });
        } finally {
            this._suppressLocalModifiedTouch = false;
        }
        return this;
    }

    /**
     * @description Called after a save to the cloud was answered, with the
     * localLastModified there was when it was sent. An edit stored while the
     * save was in flight was not in it, so the item still needs a sync: marked
     * as synced, it was never sent once the page reloaded (2026-12-25).
     * @param {Number|null} sentStamp
     * @returns {SvSyncableJsonGroup} This instance
     * @category Sync
     */
    didSyncToCloudAsOf (sentStamp) {
        const wasEditedSince = this.localLastModified() !== sentStamp;
        this.didSyncToCloud(Date.now());
        if (wasEditedSince) {
            this.touchLocalModified(); // in the cloud, and behind that edit
        }
        return this;
    }

    /**
     * @description Called after successfully syncing FROM the cloud.
     * Sets both timestamps to indicate local and cloud are in sync.
     * @param {Number} cloudTimestamp - The cloud's lastModified timestamp
     * @returns {SvSyncableJsonGroup} This instance
     * @category Sync
     */
    didSyncFromCloud (cloudTimestamp) {
        // Backend timestamp shapes vary (Firestore Timestamp, Date, millis,
        // or a seconds/nanos pair once a Timestamp has crossed JSON) —
        // SvFsNode.lastModified is deliberately untyped — but these stamps are
        // Number slots. A raw Timestamp object failed slot validation and
        // nulled BOTH stamps on every manifest placeholder (prod 2026-07-10).
        // Date.asMillis is the shared coercion; this is NOT the only door —
        // SvSyncCollectionSource sets these stamps directly and compares them,
        // and normalizes at those sites too.
        cloudTimestamp = Date.asMillis(cloudTimestamp);
        this._suppressLocalModifiedTouch = true;
        try {
            SvObjectPool.applyAsNonEdit(() => {
                this.setCloudLastModified(cloudTimestamp);
                this.setLocalLastModified(cloudTimestamp);
            });
        } finally {
            this._suppressLocalModifiedTouch = false;
        }
        // last: what the cloud sync applied (and these stamps) is not an edit
        this.markPendingChangesAsNonEdits();
        return this;
    }

    /**
     * @description Returns metadata for cloud storage.
     * Subclasses override to include bounded JSON description fields. Keep
     * this deterministic: storage associates the result with its snapshot.
     * Do not include timestamps, private notes, full documents, or assets.
     * @returns {Object} Metadata object with title, subtitle and type
     * @category Sync
     */
    cloudMetadata () {
        return {
            type: this.svType(),
            title: this.title ? this.title() : this.jsonId(),
            subtitle: this.subtitle ? this.subtitle() : ""
        };
    }

    /**
     * @description Ensures content is fetched. If already fetched, returns immediately.
     * If unfetched, triggers fetch from contentSource; callers that ask while
     * a fetch is in flight share it. A "fetching" state loaded from storage
     * (the app closed mid-fetch) has no fetch behind it, so it fetches again.
     * @returns {Promise<SvSyncableJsonGroup>} This node after fetching completes
     * @category Fetching
     */
    async asyncEnsureFetched () {
        if (this.isFetched()) {
            return this;
        }
        return this.inFlightPromiseNamed("fetch", () => this.asyncFetchContent());
    }

    /**
     * @description Fetches the content from contentSource, unless the node
     * was edited locally while the fetch was in flight (local wins).
     * @returns {Promise<SvSyncableJsonGroup>} This node
     * @category Fetching
     */
    async asyncFetchContent () {
        const source = this.contentSource();
        if (!source) {
            throw new Error("Cannot fetch: no contentSource set on " + this.svTypeId());
        }
        this.setFetchState("fetching");
        const fetchStartTime = Date.now();
        try {
            const json = await source.asyncFetchItem(this.jsonId());
            const localMod = this.localLastModified();
            if (localMod && localMod > fetchStartTime) {
                this.isDebugging() && console.log("CLOUDSYNC [SvSyncableJsonGroup] Local modifications during fetch, skipping cloud data for:", this.svTypeId());
                this.setFetchState("fetched");
                return this;
            }
            this.applyFetchedJson(json);
            return this;
        } catch (error) {
            await this.onFetchError(source, error);
            throw error;
        }
    }

    /**
     * @description Takes fetched content in, and notes that it came from the
     * cloud.
     * @param {Object|null} json
     * @category Fetching
     */
    applyFetchedJson (json) {
        if (json) {
            this.setCloudJson(json);
        }
        this.setFetchState("fetched");
        if (this.didSyncFromCloud) {
            this.didSyncFromCloud(this.cloudLastModified() || Date.now());
        }
    }

    /**
     * @description Records a failed fetch, and lets the source handle an
     * item it cannot read (an incompatible format: tell the user, delete it).
     * @param {Object} source
     * @param {Error} error
     * @category Fetching
     */
    async onFetchError (source, error) {
        this.setFetchState("fetchError");
        console.error("Failed to fetch content for " + this.svTypeId() + ": " + error.message);
        if (source.handleCloudItemError) {
            await source.handleCloudItemError(this.jsonId(), error);
        }
    }

    /**
     * @description Called when this node is about to be accessed (e.g., opened in UI).
     * Triggers async fetch if content is unfetched.
     * @category Fetching
     */
    prepareToAccess () {
        super.prepareToAccess();
        // Trigger fetch if unfetched (fire-and-forget, view will update when done)
        if (this.isUnfetched() && this.contentSource()) {
            this.asyncEnsureFetched().catch(e => {
                console.error("Failed to fetch on access:", e.message);
            });
        }
    }

    // --- Mutation Tracking ---

    /**
     * @description This node or a descendant stored a real change to its
     * content (SvObjectPool.announceContentChanges) — the one thing that marks
     * it locally modified. A didUpdateNode alone does not: loading, recomputing
     * a derived value and wiring up views all update nodes without editing
     * anything, and stamping on them made every opened document look edited
     * (dirty-local-wins then kept stale copies, and catalog documents were
     * pushed on load). Skipped while the item is not fully fetched, and while
     * didSyncToCloud / didSyncFromCloud align the stamps deliberately.
     * @category Sync
     */
    didStoreChangedContent () {
        if (this.isFetched() && !this._suppressLocalModifiedTouch) {
            this.touchLocalModified();
        }
        super.didStoreChangedContent();
    }

    // --- Subtitle Override for Fetch State ---

    /**
     * @description Gets the subtitle, appending fetch state indicator when fetching.
     * @returns {String} The subtitle
     * @category Display
     */
    subtitle () {
        let result = super.subtitle() ?? "";
        if (this.isFetching()) {
            result += " (fetching)";
        }
        return result;
    }


    // --- Cloud JSON Serialization ---

    // HELPER METHODS

    asCloudJson () {
        return this.serializeToJson("Cloud", []);
    }

    setCloudJson (json) {
        this.deserializeFromJson(json, "Cloud", []);
        this.assertCloudJson(json);
        return this;
    }

    assertCloudJson (json) {
        // verify that the cloud json matches the json and show a diff and throw an error if they don't match
        let cloudJson = this.asCloudJson();
        const s1 = JSON.stableStringify(json);
        const s2 = JSON.stableStringify(cloudJson);
        if (s1 !== s2) {
            console.error("assertCloudJson failed");
            const diff = SvGlobals.get("jsondiffpatch").diff(json, cloudJson);
            const diffString = JSON.stringify(diff, null, 2);
            console.log("diff: " + diffString);
            throw new Error("assertCloudJson failed: " + diffString);
        }
        return this;
    }

}.initThisClass());
