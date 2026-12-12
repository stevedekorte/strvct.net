"use strict";

/** * @module library.node.storage.nodes
 */

/** * @class SvStorableNode
 * @extends SvStyledNode
 * @classdesc SvStorableNode is a thin subclass that overrides some slots and marks them as shouldStore.
 * It also hooks didUpdateSlot() to didMutate so SvObjectPool (if observing mutations) gets told it needs to store the change.
 */

(class SvStorableNode extends SvStyledNode {

    /**
     * @description Initializes the prototype slots for the SvStorableNode.
     * @category Initialization
     */
    initPrototypeSlots () {
        this.setShouldStore(true);
        this.setShouldScheduleDidInit(true);
        //this.setShouldStoreSubnodes(true)

        /**
         * @member {boolean} canDelete
         * @description Indicates if the node can be deleted.
         * @category Node Properties
         */
        {
            const slot = this.overrideSlot("canDelete", false);
            slot.setShouldStoreSlot(true);  // defined in SvNode, but we want to store it
        }

        /**
         * @member {string|null} title
         * @description The title of the node.
         * @category Node Properties
         */
        {
            const slot = this.overrideSlot("title", null);
            slot.setShouldStoreSlot(true);
        }

        /**
         * @member {string} subtitle
         * @description The subtitle of the node.
         * @category Node Properties
         */
        {
            const slot = this.overrideSlot("subtitle", "");
            slot.setShouldStoreSlot(true);
        }

        /**
         * @member {boolean} nodeFillsRemainingWidth
         * @description Indicates if the node fills the remaining width.
         * @category Layout
         */
        {
            const slot = this.overrideSlot("nodeFillsRemainingWidth", false);
            slot.setShouldStoreSlot(true);
            slot.setCanEditInspection(true);
            slot.setCanInspect(true);
        }

        /**
         * @member {SvSubnodesArray|null} subnodes
         * @description The subnodes of the current node.
         * @category Node Structure
         */
        {
            const slot = this.overrideSlot("subnodes", null);
            //subnodesSlot.setOwnsSetter(true)
            slot.setShouldStoreSlot(true);
            slot.setDoesHookGetter(true);
            //slot.setHookedGetterIsOneShot(true)
            //slot.setIsLazy(true) // no point in using this until we have coroutines?
            slot.setInitProto(SvSubnodesArray);

            assert(slot.doesHookGetter());
        }

        /*
        {
            const slot = this.newSlot("lazySubnodeCount", null)
            slot.setShouldStoreSlot(false)
        }
        */
    }

    /**
     * @description Initializes the prototype.
     * @category Initialization
     */
    initPrototype () {
    }

    /**
     * @description Handles updates to slots.
     * @param {Object} aSlot - The slot being updated.
     * @param {*} oldValue - The old value of the slot.
     * @param {*} newValue - The new value of the slot.
     * @category Slot Management
     */
    didUpdateSlot (aSlot, oldValue, newValue) {
        super.didUpdateSlot(aSlot, oldValue, newValue);

	    if (!this.shouldStore() || !this.isInstance()) {
	        return this;
	    }

        if (aSlot.shouldStoreSlot() && !(oldValue instanceof SvStoreRef)) {
            // An SvStoreRef → value transition is a lazy slot MATERIALIZING —
            // a load, not an edit: the store already holds exactly the value
            // being written back, so marking dirty would re-store known state
            // (and, mid-store-pass, trip the pool's double-store guard). The
            // classification is DERIVED from the transition itself (the
            // SvStoreRef survives to the setter — see
            // Slot.onInstanceMaterializeLazySlot), so genuinely new or changed
            // objects during someone else's materialization still didMutate
            // normally. Every other transition is a real edit and dirties.
            this.didMutate();
        }

        // TODO: HACK, add a switch for this feature
        // TODO: find a way to avoid this?
        /*
        if (newValue !== null && this._subnodes && this._subnodes.includes(oldValue)) {
            newValue.setParentNode(this)
            this.subnodes().replaceOccurancesOfWith(oldValue, newValue)
            //this.logDebug(" this.subnodes().replaceOccurancesOfWith(", oldValue, ",", newValue, ")")
        }
        */
    }

    /*
    didUpdateSlotSubnodes (oldValue, newValue) {
        super.didUpdateSlotSubnodes(oldValue, newValue)
        this.updateLazySubnodeCount()
        return this
    }
    */

    /*
    updateLazySubnodeCount () {
        if (this._subnodes) {
            this.setLazySubnodeCount(this.subnodes().length)
        }
    }
    */

    /**
     * @description Handles changes to the subnode list.
     * @returns {SvStorableNode} Returns this instance.
     * @category Node Structure
     */
    /**
     * @description Pools are deleted explicitly and deletion cascades down the
     * ownership tree (Plans/Record Store §3): a pool root detached from its
     * folder loses its pool — unless it is re-attached before the end of the
     * event loop (a move, a placeholder swap that keeps the instance).
     * @category Record Store
     */
    didUpdateSlotParentNode (oldValue, newValue) {
        super.didUpdateSlotParentNode(oldValue, newValue);
        const wasPoolRoot = oldValue && oldValue.subnodesArePools && oldValue.subnodesArePools();
        if (wasPoolRoot && !newValue) {
            this.scheduleMethod("deletePoolIfDetached");
        }
        const joinsWindow = newValue && newValue.subnodesAreWindowed && newValue.subnodesAreWindowed();
        if (joinsWindow) {
            this.noteWindowedLeaving(newValue, false);
            this.enrollAsWindowedElement(newValue);
        }
        const leavesWindow = oldValue && oldValue.subnodesAreWindowed && oldValue.subnodesAreWindowed() && !newValue;
        if (leavesWindow) {
            this.noteWindowedLeaving(oldValue, true);
            this.scheduleMethod("deleteWindowedRowIfDetached");
        }
        return this;
    }

    /**
     * @description Removing all of a windowed collection's subnodes also
     * discards the elements it has not loaded (they are in the store only).
     * @returns {SvStorableNode}
     * @category Record Store
     */
    removeAllSubnodes () {
        if (this.subnodesAreWindowed()) {
            const pool = this.windowedPool();
            if (pool) {
                pool.discardUnloadedWindowedElementsOf(this);
            }
        }
        return super.removeAllSubnodes();
    }

    /**
     * @description Tells the collection's pool this element is leaving (its
     * row goes on a later tick) or back, so a window load in between does not
     * load it back.
     * @param {SvNode} collection
     * @param {Boolean} isLeaving
     * @category Record Store
     */
    noteWindowedLeaving (collection, isLeaving) {
        const pool = SvObjectPool.poolOfObject(collection) || SvObjectPool.poolOfObject(this);
        if (pool && pool.leavingWindowedPids) {
            if (isLeaving) {
                pool.leavingWindowedPids().add(this.puuid());
            } else {
                pool.leavingWindowedPids().delete(this.puuid());
            }
        }
        return this;
    }

    /**
     * @description An element of a windowed collection is not referenced by any
     * record (membership is its row's parentId), so it joins the pool when it is
     * attached — enrollment on attach (Plans/Record Store §4) — unless the attach
     * is a window load, which is not an edit.
     * @category Record Store
     */
    enrollAsWindowedElement (collection) {
        const pool = SvObjectPool.poolOfObject(collection);
        if (!pool || pool.isLoadingWindow() || !this.shouldStore()) {
            this.warnIfEnrollmentSkipped(collection, pool);
            return this;
        }
        if (!pool.hasActiveObject(this)) {
            pool.addActiveObject(this);
        }
        pool.addDirtyObject(this);
        return this;
    }

    /**
     * @description A new element (no row yet) that joins a windowed collection
     * during a window load is not enrolled, so it is never stored — it
     * vanishes on reload, and a replica never receives it. Diagnostic.
     * @category Record Store
     */
    warnIfEnrollmentSkipped (collection, pool) {
        if (!pool || !this.shouldStore() || (pool.isReplica && pool.isReplica())) {
            return this; // no pool yet: the collection enrolls its elements when it is stored (enrollWindowedElementsOf)
        }
        if (!pool.rowForPid(this.puuid())) {
            console.warn("[SvStorableNode] new windowed element " + this.svType() + " " + this.puuid() + " joined " + collection.svType() + " during a window load — not enrolled, so it will not be stored", new Error().stack);
        }
        return this;
    }

    /**
     * @description Applies state that is not a local edit — the cloud's copy,
     * a host's snapshot or patches — to this node: it is stored, but no
     * document counts it as edited (SvObjectPool.applyAsNonEdit). fn must be
     * synchronous.
     * @param {Function} fn
     * @returns {*} fn's result
     * @category Record Store
     */
    applyAsNonEdit (fn) {
        return SvObjectPool.applyAsNonEdit(fn);
    }

    /**
     * @description The changes pending for this node and its descendants
     * (dirty, not yet stored) are not local edits — a cloud sync that applied
     * them just finished. No-op when it is in no pool.
     * @category Record Store
     */
    /**
     * @description Whether this node or a descendant has an edit not yet
     * flushed to the store (SvObjectPool.hasPendingEditsWithin).
     * @returns {Boolean}
     * @category Record Store
     */
    hasPendingEdits () {
        const pool = SvObjectPool.poolOfObject(this);
        return !!(pool && pool.hasPendingEditsWithin(this));
    }

    markPendingChangesAsNonEdits () {
        const pool = SvObjectPool.poolOfObject(this);
        if (pool) {
            pool.markPendingChangesAsNonEditsUnder(this);
        }
        return this;
    }

    deleteWindowedRowIfDetached () {
        if (this.parentNode()) {
            return this;
        }
        const pool = SvObjectPool.poolOfObject(this);
        if (pool && !pool.acceptsRowDeletions()) {
            return this; // closing or closed since: the close deletes the row (asyncDeleteLeavingWindowedRows)
        }
        if (pool && pool.hasRecordForPid(this.puuid())) {
            pool.asyncDeleteRecordRow(this.puuid()) // its subtree is swept by the next collect
                .then(() => pool.leavingWindowedPids().delete(this.puuid()));
        } else if (pool) {
            pool.leavingWindowedPids().delete(this.puuid());
        }
        return this;
    }

    deletePoolIfDetached () {
        if (this.parentNode()) {
            return this; // re-attached
        }
        const pool = SvObjectPool.poolOfObject(this);
        const isCurrent = pool && pool.recordStore().pools().get(pool.poolId()) === pool; // not a stale instance whose pool was re-imported
        if (isCurrent && !pool.isHomePool() && pool.poolId() === this.puuid()) {
            pool.asyncDeletePool();
        }
        return this;
    }

    didChangeSubnodeList () {
        super.didChangeSubnodeList();
        this.warnIfSubnodeCountIsLarge();
        return this;
    }

    /**
     * @description Record size discipline (Plans/Record Store §5): a collection
     * past this many elements is a signal to window it. A console warning, never
     * a throw — play must not halt on a long list. Windowed candidates (a chat,
     * its history) answer Infinity.
     * @category Record Size
     */
    subnodeCountWarningThreshold () {
        return 1000;
    }

    warnIfSubnodeCountIsLarge () {
        const count = this._subnodes ? this._subnodes.length : 0;
        if (count > this.subnodeCountWarningThreshold() && !this._warnedSubnodeCount) {
            this._warnedSubnodeCount = true;
            console.warn(this.logPrefix() + "collection has " + count + " subnodes (over " + this.subnodeCountWarningThreshold() + ") — a candidate for a windowed collection (Plans/Record Store §6)");
        }
        return this;
    }

    /**
     * @description Gets the count of subnodes.
     * @returns {number} The number of subnodes.
     * @category Node Structure
     */
    subnodeCount () {
        if (this.subnodesAreWindowed()) {
            const pool = this.windowedPool();
            if (pool) {
                return pool.windowedElementCount(this); // what the store holds, loaded or not
            }
        }
        if (this.slotIsPendingMaterialization("subnodes")) {
            return this.subnodes().length; // asking for the count is asking for the value
        }
        if (!this._subnodes) {
            return this.lazySubnodeCount();
        }
        return this._subnodes.length;
    }

    /**
     * @description Prepares the node for first access.
     * @returns {SvStorableNode} Returns this instance.
     * @category Initialization
     */
    prepareForFirstAccess () {
        super.prepareForFirstAccess();
        if (this.subnodesAreWindowed()) {
            this.loadLatestWindow();
        }
        return this;
    }

}.initThisClass());
