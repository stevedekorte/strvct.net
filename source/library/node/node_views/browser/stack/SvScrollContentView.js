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
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {SvObservation} ownMessageObservation - Observation of the
         * node's didSendOwnMessage notes (a chat's local user sent a message).
         * @category Notification
         */
        {
            const slot = this.newSlot("ownMessageObservation", null);
            slot.setSlotType("SvObservation");
        }
    }

    /**
     * Prepare the view for retirement.
     * @returns {SvScrollContentView} The current instance.
     * @category Lifecycle
     */
    prepareToRetire () {
        super.prepareToRetire();
        this.stopWatchingOwnMessages();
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
     * Set the node for this view: a chat opens at its bottom, and its local
     * user's sends are watched.
     * @param {Object} aNode - The node to set.
     * @returns {SvScrollContentView} The current instance.
     * @category Node Management
     */
    setNode (aNode) {
        const didChange = this.node() !== aNode;
        super.setNode(aNode);
        if (didChange) {
            this.stopWatchingOwnMessages();
            if (aNode && this.isChatNode(aNode)) {
                this.didOpenChat(aNode);
            }
        }
        return this;
    }

    isChatNode (aNode) {
        return aNode.subviewsScrollSticksToBottom ? aNode.subviewsScrollSticksToBottom() : false;
    }

    /**
     * A chat was opened in this view: the scroller lands at its bottom.
     * @param {SvNode} aNode
     * @returns {SvScrollContentView} The current instance.
     * @category Scrolling
     */
    didOpenChat (aNode) {
        this.setJustifyContent("flex-end");
        const scrollView = this.scrollView();
        if (scrollView instanceof SvScrollView) {
            scrollView.setSticksToBottom(true);
            SvScrollTrace.shared().noteLanding(aNode);
            scrollView.chatScroller().didOpen();
        }
        this.setOwnMessageObservation(this.watchForNoteFrom("didSendOwnMessage", aNode));
        return this;
    }

    stopWatchingOwnMessages () {
        const obs = this.ownMessageObservation();
        if (obs) {
            obs.stopWatching();
            this.setOwnMessageObservation(null);
        }
        return this;
    }

    /**
     * Handles the didSendOwnMessage note: the scroller puts that message's
     * tile at the top. Deferred a turn: the note is posted before the views
     * sync, so the tile may not exist yet.
     * @param {SvNotification} aNote - Its info is the sent message.
     * @returns {SvScrollContentView} The current instance.
     * @category Scrolling
     */
    didSendOwnMessage (aNote) {
        const message = aNote.info();
        this.addWeakTimeout(() => {
            this.syncFromNodeNow(); // so the tile exists
            const tile = message ? this.subviewForNode(message) : null;
            const scroller = this.scrollView() ? this.scrollView().chatScroller() : null;
            SvScrollTrace.shared().record("sendAsked", { shown: !!tile });
            if (tile && scroller) {
                scroller.didSendOwnMessage(tile.element());
            }
        }, 0);
        return this;
    }

    /**
     * Whether this content view lives inside a stick-to-bottom scroll view.
     * Used by tile selection code to skip native scrollIntoView calls that
     * would fight the chat scroller.
     * @returns {Boolean} Whether the parent scroll view sticks to bottom.
     * @category Hierarchy
     */
    isInStickToBottomScrollView () {
        const scrollView = this.scrollView();
        return !!(scrollView && scrollView.sticksToBottom && scrollView.sticksToBottom());
    }

}.initThisClass());
