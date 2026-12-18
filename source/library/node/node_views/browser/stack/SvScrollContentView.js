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
    }

    /**
     * Prepare the view for retirement.
     * @returns {SvScrollContentView} The current instance.
     * @category Lifecycle
     */
    prepareToRetire () {
        super.prepareToRetire();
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
     * user's sends reach didSendOwnMessage.
     * @param {Object} aNode - The node to set.
     * @returns {SvScrollContentView} The current instance.
     * @category Node Management
     */
    setNode (aNode) {
        const didChange = this.node() !== aNode;
        super.setNode(aNode);
        if (didChange) {
            if (aNode && this.isChatNode(aNode)) {
                this.didOpenChat(aNode);
            } else {
                this.setJustifyContent(null); // a column reused for a non-chat node: its tiles start at the top again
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
        return this;
    }

    /**
     * Handles the didSendOwnMessage note (delivered by this node view's own
     * observation of its node, like every note it sends): the scroller puts that message's
     * tile at the top. Deferred a turn: the note is posted before the views
     * sync, so the tile may not exist yet; and it may not be shown for a
     * while (a guest's message can show only when the host's copy does), so
     * the scroller waits for it.
     * @param {SvNotification} aNote - Its info is the sent message.
     * @returns {SvScrollContentView} The current instance.
     * @category Scrolling
     */
    didSendOwnMessage (aNote) {
        const message = aNote.info();
        this.addWeakTimeout(() => {
            this.syncFromNodeNow(); // so the tile exists
            const scroller = this.scrollView() ? this.scrollView().chatScroller() : null;
            if (message && scroller) {
                scroller.expectOwnMessage(() => this.shownTileElementFor(message)); // shown now, or when it shows
            }
        }, 0);
        return this;
    }

    /**
     * The element of the tile showing a message, if one is shown: the node
     * says which subnode shows it (itself, or one that replaced it).
     * @param {SvNode} message
     * @returns {Element|null}
     * @category Scrolling
     */
    shownTileElementFor (message) {
        const node = this.node();
        const tile = node ? this.subviewForNode(node.subnodeShowing(message)) : null;
        return (tile && tile.element().isConnected) ? tile.element() : null;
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
