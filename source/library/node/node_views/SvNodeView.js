"use strict";

/** * @module library.node.node_views
 */

/** * @class SvNodeView
 * @extends SvStyledDomView
 * @classdesc
 * SvNodeView represents a view for a node in the application.
 * It handles the synchronization between the node model and its visual representation.


 */

(class SvNodeView extends SvStyledDomView {

    /**
     * @description Initializes the prototype slots for the SvNodeView.
     */
    initPrototypeSlots () {
        /**
         * @member {Boolean} isShownInPlace
         * @description Whether this view shows its node in place inside
         * another view (a picture inside the reply that placed it), so the
         * node is shown here even when its parent does not show it as a
         * subnode.
         * @category Visibility
         */
        {
            const slot = this.newSlot("isShownInPlace", false);
            slot.setSlotType("Boolean");
        }
        /**
         * @member {SvNode} node
         * @description The node associated with this view.
         */
        {
            const slot = this.newSlot("node", null);
            slot.setSlotType("SvNode");
        }

        /**
         * @member {Class} defaultSubviewProto
         * @description The default prototype for subviews.
         */
        {
            const slot = this.newSlot("defaultSubviewProto", null);
            slot.setSlotType("SvDomView class");
        }

        /**
         * @member {Class} overrideSubviewProto
         * @description The override prototype for subviews.
         */
        {
            const slot = this.newSlot("overrideSubviewProto", null);
            slot.setSlotType("SvDomView class");
        }

        /**
         * @member {SvObservation} nodeObservation
         * @description The observation object for the node.
         */
        {
            const slot = this.newSlot("nodeObservation", null);
            slot.setSlotType("SvObservation");
        }

        /**
         * @member {boolean} isInspecting
         * @description Indicates if the view is in inspection mode.
         */
        {
            const slot = this.newSlot("isInspecting", false);
            slot.setSlotType("Boolean");
        }
    }

    /**
     * @description Initializes the SvNodeView.
     * @returns {SvNodeView} The current instance.
     */
    init () {
        super.init();
        this.setNodeObservation(SvNotificationCenter.shared().newObservation().setObserver(this));
        this.updateSubnodeToSubviewMap();
        return this;
    }

    /**
     * @description Sets the node for this view.
     * @param {SvNode} aNode - The node to set.
     * @returns {SvNodeView} The current instance.
     */
    setNode (aNode) {
        if (this._node !== aNode) {
            this.stopWatchingNode();
            this._node = aNode;
            this.startWatchingNode();

            this.updateElementIdLabel();
            this.didChangeNode();
        }

        return this;
    }

    /**
     * @description Gets the theme class name for this view.
     * @returns {string} The theme class name.
     */
    themeClassName () {
        if (this.node()) {
            const name = this.node().themeClassName();
            if (name) {
                return name;
            }
        }
        return super.themeClassName();
    }

    /**
     * @description Updates the element ID label.
     * @returns {SvNodeView} The current instance.
     */
    updateElementIdLabel () {
        this.element().id = this.svDebugId();
        return this;
    }

    /**
     * @description Handles changes to the node.
     * @returns {SvNodeView} The current instance.
     */
    didChangeNode () {
        if (this.node()) {
            this.scheduleSyncFromNode();
        }
        return this;
    }

    /**
     * @description Starts watching the node for changes.
     * @returns {SvNodeView} The current instance.
     */
    startWatchingNode () {
        if (this.node()) {
            this.nodeObservation().setSender(this.node()).startWatching();
        }
        return this;
    }

    /**
     * @description Stops watching the node for changes.
     * @returns {SvNodeView} The current instance.
     */
    stopWatchingNode () {
        if (this.node()) {
            this.nodeObservation().stopWatching();
        }
        return this;
    }

    /**
     * @description Prepares the view for removal.
     * @returns {SvNodeView} The current instance.
     */
    willRemove () {
        super.willRemove();
        this.stopWatchingNode();
        return this;
    }

    /**
     * @description A retired view stops following its node. willRemove only
     * runs for the view taken out of its parent; the views inside it are
     * retired (retireSubviewTree) without it, and one still watching its node
     * would schedule a sync on a view with no element ("Cannot read
     * properties of null (reading 'style')" in a later applyStyles).
     * @returns {SvNodeView} The current instance.
     */
    prepareToRetire () {
        this.stopWatchingNode();
        return super.prepareToRetire();
    }

    /**
     * @description Gets the prototype for subviews.
     * @returns {Class} The subview prototype.
     */
    subviewProto () {
        if (this.node()) {
            const vc = this.node().nodeTileClass();
            if (vc) {
                return vc;
            }
        }
        return super.subviewProto();
    }

    /**
     * @description Gets the subview for a given node.
     * @param {SvNode} aNode - The node to get the subview for.
     * @returns {SvNodeView} The subview for the node.
     */
    subviewForNode (aNode) {
        assert(this._subnodeToSubview);
        return this._subnodeToSubview[aNode];
    }

    /**
     * @description Points a subview at another instance of its node. Subviews
     * are found by the node's type and puuid, so an instance swapped in for
     * one with the same identity — a loaded document replacing its row
     * placeholder — reuses the old subview, which must follow the swap or it
     * (and any column opened from it) keeps acting on the replaced instance.
     * @param {SvNodeView} subview
     * @param {SvNode} subnode - the instance now in the parent's subnodes
     * @returns {SvNodeView}
     */
    rebindSubview (subview, subnode) {
        subview.setNode(subnode);
        this.didRebindSubview(subview);
        return this;
    }

    /**
     * @description Hook: a subview now shows another instance of its node.
     * @param {SvNodeView} subview
     */
    didRebindSubview (/*subview*/) {
    }

    /**
     * @description Updates the map of subnodes to subviews.
     * @returns {SvNodeView} The current instance.
     */
    updateSubnodeToSubviewMap () {
        const dict = {};
        this.subviews().forEach(sv => {
            if (sv.node) {
                dict.atSlotPut(sv.node(), sv);
            }
        });
        this._subnodeToSubview = dict;
        return this;
    }

    /**
     * @description Gets the subview prototype for a subnode.
     * @param {SvNode} aSubnode - The subnode to get the prototype for.
     * @returns {Class} The subview prototype.
     */
    subviewProtoForSubnode (aSubnode) {
        let proto = this.overrideSubviewProto();

        if (!proto) {
		    proto = aSubnode.nodeViewClass();
        }

        if (!proto) {
            proto = this.defaultSubviewProto();
        }

        return proto;
    }

    /**
     * @description Creates a new subview for a subnode.
     * @param {SvNode} aSubnode - The subnode to create a subview for.
     * @returns {SvNodeView} The new subview.
     */
    newSubviewForSubnode (aSubnode) {
        if (!aSubnode) {
            throw new Error("null aSubnode");
        }

        const proto = this.subviewProtoForSubnode(aSubnode);

        if (!proto) {
            throw new Error("no subviewProto for subnode " + aSubnode.svTypeId());
        }

        const instance = proto.clone();

        instance.setNode(aSubnode);
        return instance;
    }

    /**
     * @description Updates the subviews.
     * @returns {SvNodeView} The current instance.
     */
    updateSubviews () {
        return this;
    }

    /**
     * @description Gets the flattened subnodes.
     * @param {number} [depth=0] - The depth to flatten to.
     * @returns {Array<SvNode>} The flattened subnodes.
     */
    flattenedSubnodes (depth) {
        if (Type.isUndefined(depth)) {
            depth = 0;
        }
        const subnodes = this.node().subnodes();
        const flattened = [];
        subnodes.forEach(subnode => {
            flattened.push(subnode);
            if (depth > 0) {
                subnode.subnodes().forEach(sub => flattened.push(sub));
            }
        });

        return flattened;
    }

    /**
     * @description Gets the visible subnodes.
     * @returns {Array<SvNode>} The visible subnodes.
     */
    visibleSubnodes () {
        const node = this.node();
        return node.subnodes().filter(subnode => node.subnodeIsVisible(subnode));
    }

    /**
     * @description Syncs CSS from the node.
     * @returns {SvNodeView} The current instance.
     */
    syncCssFromNode () {
        const node = this.node();

        const dict = node ? node.cssVariableDict() : null;
        if (dict) {
            this.applyCssVariableDict(dict);
        }
        return this;
    }


    /**
     * @description Syncs the view from the node.
     * @returns {boolean} True if subnodes changed, false otherwise.
     */
    syncFromNode () {
        let subnodesDidChange = false;
        const node = this.node();

        if (!node) {
            if (this.subviews().length > 0) {
                this.removeAllSubviews();
                return true;
            }
            return false;
        }

        this.syncCssFromNode();

        node.prepareToSyncToView();
        this.updateSubnodeToSubviewMap();

        const newSubviews = [];

        if (this.visibleSubnodes().hasDuplicates()) {
            throw new Error("visibleSubnodes has duplicates");
        }

        this.visibleSubnodes().forEach(subnode => {
            let subview = undefined;

            subview = this.subviewForNode(subnode);

            if (subview && subview.node && subview.node() !== subnode) {
                this.rebindSubview(subview, subnode);
            }

            if (!subview) {
                subview = this.newSubviewForSubnode(subnode);
            }

            if (Type.isNull(subview)) {
                throw new Error("null subview");
            }

            newSubviews.push(subview);
        });

        if (!newSubviews.isEqual(this.subviews())) {
            subnodesDidChange = true;
            this.removeAllSubviews();
            this.addSubviews(newSubviews);
            this.updateSubnodeToSubviewMap();
        }

        this.subviews().forEach(subview => subview.syncFromNodeNow());

        return subnodesDidChange;
    }

    /**
     * @description Flips the border color of the view.
     */
    flipBorderColor () {
        const coinFlip = (Math.floor(Math.random() * 10) % 2 === 0);
        const color = coinFlip ? "red" : "blue";
        this.element().style.border = "1px dashed " + color;
    }

    /**
     * @description Handles updates to slots.
     * @param {Object} aSlot - The slot that was updated.
     * @param {*} oldValue - The old value of the slot.
     * @param {*} newValue - The new value of the slot.
     */
    didUpdateSlot (aSlot, oldValue, newValue) {
        super.didUpdateSlot(aSlot, oldValue, newValue);

        if (aSlot.syncsToNode()) {
            this.scheduleSyncToNode();
        }
    }

    /**
     * @description Syncs the view to the node.
     * @returns {SvNodeView} The current instance.
     */
    syncToNode () {
        const node = this.node();
        if (node) {
            //node.didUpdateNodeIfInitialized();
        }
        return this;
    }

    /**
     * @description Handles node updates.
     * @param {Object} aNote - The notification object.
     */
    onUpdatedNode (aNote) {
        assert(aNote);
        this.scheduleSyncFromNode();
    }

    /**
     * @description Schedules a sync to the node.
     * @param {number} [priority=0] - The priority of the sync.
     * @returns {SvNodeView} The current instance.
     */
    scheduleSyncToNode (priority = 0) {
        if (this.hasScheduleSyncFromNode()) {
            this.hasScheduleSyncFromNode();
            console.log("SKIPPING scheduleSyncToNode because hasScheduleSyncFromNode");
            this.unscheduleSyncFromNode();
            return this;
        }

        SvSyncScheduler.shared().scheduleTargetAndMethod(this, "syncToNode", priority);
        return this;
    }

    /**
     * @description Checks if a sync to node is scheduled.
     * @returns {boolean} True if a sync to node is scheduled, false otherwise.
     */
    hasScheduleSyncToNode () {
        return SvSyncScheduler.shared().isSyncingOrScheduledTargetAndMethod(this, "syncToNode");
    }

    /**
     * @description Checks if a sync from node is scheduled.
     * @returns {boolean} True if a sync from node is scheduled, false otherwise.
     */
    hasScheduleSyncFromNode () {
        return SvSyncScheduler.shared().isSyncingOrScheduledTargetAndMethod(this, "syncFromNode");
    }

    /**
     * @description Schedules a sync from the node.
     * @returns {SvNodeView} The current instance.
     */
    scheduleSyncFromNode () {
        assert(!this.hasScheduleSyncToNode());
        SvSyncScheduler.shared().scheduleTargetAndMethod(this, "syncFromNode", 2);
        return this;
    }

    /**
     * @description Unschedules a sync from the node.
     */
    unscheduleSyncFromNode () {
        SvSyncScheduler.shared().unscheduleTargetAndMethod(this, "syncFromNode");
    }

    /**
     * @description Syncs from the node immediately.
     */
    syncFromNodeNow () {
        this.unscheduleSyncFromNode();
        this.syncFromNode();
    }

    /**
     * @description Gets the log name for this view.
     * @returns {string} The log name.
     */
    logName () {
        return this.svType();
    }

    /**
     * @description Logs a message.
     * @param {string} msg - The message to log.
     * @returns {SvNodeView} The current instance.
     */
    log (msg) {
        const s = "[" + this.logName() + "] " + msg;
        console.log(s);
        return this;
    }

    /**
     * @description Handles visibility changes.
     * @returns {SvNodeView} The current instance.
     */
    onVisibility () {
	    super.onVisibility();
	    const node = this.node();
	    if (node) {
	        node.nodeBecameVisible();
	    }

	    return this;
    }

    /**
     * @description Sets the value of the view.
     * @param {*} newValue - The new value to set.
     * @returns {SvNodeView} The current instance.
     */
    setValue (newValue) {
        this.setInnerHtml(newValue);
        return this;
    }

    /**
     * @description Gets the value of the view.
     * @returns {*} The value of the view.
     */
    value () {
        return this.innerHtml();
    }

    /**
     * @description Resyncs all views.
     * @returns {SvNodeView} The current instance.
     */
    resyncAllViews () {
        if (!this.hasScheduleSyncToNode()) {
            this.scheduleSyncFromNode();
        }
        this.subviews().forEach(sv => sv.resyncAllViews());
        return this;
    }

    /**
     * @description Gets the title of the node.
     * @returns {string|null} The title of the node, or null if there is no node.
     */
    nodeTitle () {
        const node = this.node();
        if (node) {
            return node.title();
        }
        return null;
    }

    /**
     * @description Gets the description of the node.
     * @returns {string|null} The description of the node, or null if there is no node.
     */
    nodeDescription () {
        const node = this.node();
        if (node) {
            return node.svDebugId();
        }
        return null;
    }

    /**
     * @description Gets the ID of the node.
     * @returns {string} The ID of the node, or "null" if there is no node.
     */
    nodeId () {
        const node = this.node();
        const nodeId = node ? node.svDebugId() : "null";
        return nodeId;
    }

    /**
     * @description Gets the debug type ID for this view.
     * @returns {string} The debug type ID.
     */
    svDebugId () {
        let s = "view:'" + this.svTypeId() + "'";
        s += " node:'" + this.nodeId() + "'";
        s += " themeClass:'" + this.themeClassName() + "'";
        if (this.node()) {
            s += " nodeTileClassName:'" + this.node().nodeTileClassName() + "'";
        }

        if (this.isVertical) {
            s += " isVertical:" + this.isVertical();
        }
        return s;
    }

    /**
     * @description Whether this view's node is shown: as its parent says
     * (SvNode.subnodeIsVisible), or its own isVisible() at a root; always,
     * for a view showing its node in place inside another view
     * (isShownInPlace).
     * @returns {Boolean}
     */
    nodeIsVisible () {
        const node = this.node();
        if (!node) {
            return false;
        }
        if (this.isShownInPlace()) {
            return true; // shown inside another view (a picture in a reply), not as one of its parent's subnodes
        }
        const parent = node.parentNode();
        return parent ? parent.subnodeIsVisible(node) : node.isVisible();
    }

}.initThisClass());
