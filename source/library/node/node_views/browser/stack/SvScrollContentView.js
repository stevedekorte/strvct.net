/**
 * @module library.node.node_views.browser.stack
 */

"use strict";

/**
 * @class SvScrollContentView
 * @extends SvNodeView
 * @classdesc Represents a scrollable content view within a scroll view.
 */
(class SvScrollContentView extends SvNodeView {

    /**
     * Initialize prototype slots for the SvScrollContentView.
     * @description Sets up the contentMutationObserver slot for the SvScrollView sticksToBottom feature.
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {MutationObserver} contentMutationObserver - Observer for content mutations, triggers onContentMutations() event.
         * @category DOM
         */
        {
            const slot = this.newSlot("contentMutationObserver", null);
            slot.setSlotType("MutationObserver");
        }

        /**
         * @member {SvObservation} anchorScrollObservation - Observation for requestAnchorScroll notifications.
         * @category Notification
         */
        {
            const slot = this.newSlot("anchorScrollObservation", null);
            slot.setSlotType("SvObservation");
        }

        /**
         * @member {SvObservation} anchorReleaseObservation - Observation for requestAnchorRelease notifications.
         * @category Notification
         */
        {
            const slot = this.newSlot("anchorReleaseObservation", null);
            slot.setSlotType("SvObservation");
        }
    }

    /**
     * Prepare the view for retirement.
     * @description Stops the content mutation observer and calls the superclass method.
     * @returns {SvScrollContentView} The current instance.
     * @category Lifecycle
     */
    prepareToRetire () {
        super.prepareToRetire();
        this.stopContentMutationObserver();
        const obs = this.anchorScrollObservation();
        if (obs) {
            obs.stopWatching();
            this.setAnchorScrollObservation(null);
        }
        const releaseObs = this.anchorReleaseObservation();
        if (releaseObs) {
            releaseObs.stopWatching();
            this.setAnchorReleaseObservation(null);
        }
        return this;
    }

    /**
     * Get the parent scroll view.
     * @returns {SvNodeView} The parent scroll view.
     * @category Hierarchy
     */
    scrollView () {
        return this.parentView();
    }

    /**
     * Synchronize the view with its node.
     * @description Updates the sticksToBottom property of the scroll view if the node has it.
     * @returns {SvScrollContentView} The current instance.
     * @category Synchronization
     */
    syncFromNode () {
        super.syncFromNode();
        const node = this.node();
        const scrollView = this.scrollView();
        if (node && scrollView && scrollView.setSticksToBottom) {
            // Default to false so a column reused for a node without the
            // method doesn't inherit stale stick-to-bottom behavior
            const sticks = node.subviewsScrollSticksToBottom ? node.subviewsScrollSticksToBottom() : false;
            scrollView.setSticksToBottom(sticks);
        }
        return this;
    }

    /**
     * Set the node for this view.
     * @param {Object} aNode - The node to set.
     * @returns {SvScrollContentView} The current instance.
     * @category Node Management
     */
    setNode (aNode) {
        const didChange = this.node() !== aNode;
        super.setNode(aNode);

        if (didChange) {
            // Stop watching old node
            const oldObs = this.anchorScrollObservation();
            if (oldObs) {
                oldObs.stopWatching();
                this.setAnchorScrollObservation(null);
            }
            const oldReleaseObs = this.anchorReleaseObservation();
            if (oldReleaseObs) {
                oldReleaseObs.stopWatching();
                this.setAnchorReleaseObservation(null);
            }

            if (aNode) {
                if (aNode.subviewsScrollSticksToBottom && aNode.subviewsScrollSticksToBottom()) {
                    this.setJustifyContent("flex-end");
                    const scrollView = this.scrollView();
                    if (scrollView && scrollView.resetForNewContent) {
                        scrollView.setSticksToBottom(true);
                        scrollView.resetForNewContent();
                    }
                }

                // Watch for anchor scroll requests from this node
                const obs = this.watchForNoteFrom("requestAnchorScroll", aNode);
                this.setAnchorScrollObservation(obs);
                this.setAnchorReleaseObservation(this.watchForNoteFrom("requestAnchorRelease", aNode));
                //console.log("[AnchorScroll] SvScrollContentView.setNode() watching requestAnchorScroll from:", aNode.svType());
            }
        }
        return this;
    }

    /**
     * Handles the requestAnchorScroll notification.
     * Scrolls the target message's tile to the top of the viewport.
     * @param {SvNotification} aNote - The notification with the target message as info.
     * @returns {SvScrollContentView} The current instance.
     * @category Scrolling
     */
    requestAnchorScroll (aNote) {
        const targetNode = aNote.info();
        const scrollView = this.scrollView();

        //console.log("[AnchorScroll] requestAnchorScroll received, targetNode:", targetNode ? targetNode.svType() : "null");

        if (!scrollView) {
            return this;
        }

        if (!targetNode) {
            scrollView.anchorOnSubview(null);
            return this;
        }

        // Defer to allow view sync to complete — the tile may not exist yet
        // since notifications fire before the view hierarchy updates
        this.addWeakTimeout(() => {
            this.syncFromNodeNow(); // force sync so tile exists
            const subview = this.subviewForNode(targetNode);
            //console.log("[AnchorScroll]   after sync, subviewForNode:", subview ? subview.svType() : "null",
            //    "subviews:", this.subviews().length, "subnodeMap entries:", this._subnodeToSubview ? Object.keys(this._subnodeToSubview).length : 0);
            SvScrollTrace.shared().record("anchorAsked", { node: targetNode.svType(), shown: !!subview, hidden: subview ? subview.element().offsetHeight === 0 : null });
            if (subview) {
                scrollView.anchorOnSubview(subview);
            } else if (scrollView.setPendingAnchorNode) {
                // Not shown yet: a message sent while an earlier reply is still
                // being narrated waits behind it. It is anchored when it appears.
                scrollView.setPendingAnchorNode(targetNode);
            }
        }, 0);

        return this;
    }

    /**
     * Handles the requestAnchorRelease notification: the anchored exchange is
     * over (its response finished streaming), so disengage anchor mode and let
     * normal stick-to-bottom / reading-position semantics resume. Does not move
     * the scroll position.
     * @returns {SvScrollContentView} The current instance.
     * @category Scrolling
     */
    requestAnchorRelease (/*aNote*/) {
        const scrollView = this.scrollView();
        if (scrollView && scrollView.releaseAnchor) {
            scrollView.releaseAnchor();
        }
        return this;
    }

    /**
     * Whether this content view lives inside a stick-to-bottom scroll view.
     * Used by tile selection code to skip native scrollIntoView calls that
     * would fight the scroll view's intent management.
     * @returns {Boolean} Whether the parent scroll view sticks to bottom.
     * @category Hierarchy
     */
    isInStickToBottomScrollView () {
        const scrollView = this.scrollView();
        return !!(scrollView && scrollView.sticksToBottom && scrollView.sticksToBottom());
    }

    /**
     * Start the content mutation observer if it hasn't been started yet.
     * @returns {SvScrollContentView} The current instance.
     * @category DOM
     */
    startContentMutationObserverIfNeeded () {
        if (!this.contentMutationObserver()) {
            const observer = new MutationObserver((mutations) => {
                this.onContentMutations(mutations);
            });

            this.setContentMutationObserver(observer);

            const observerOptions = {
                childList: true,
                subtree: true
            };

            observer.observe(this.element(), observerOptions);
        }
        return this;
    }

    /**
     * Stop the content mutation observer.
     * @returns {SvScrollContentView} The current instance.
     * @category DOM
     */
    stopContentMutationObserver () {
        const obs = this.contentMutationObserver();
        if (obs) {
            obs.disconnect();
            this.setContentMutationObserver(null);
        }
        return this;
    }

    /**
     * Handle content mutations.
     * @param {MutationRecord[]} mutations - The array of mutation records.
     * @returns {SvScrollContentView} The current instance.
     * @category Event Handling
     */
    onContentMutations (mutations) {
        const scrollView = this.scrollView();
        if (scrollView) {
            scrollView.onContentViewMutations(mutations);
        }
        return this;
    }

}.initThisClass());
