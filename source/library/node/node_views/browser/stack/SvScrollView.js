/**
 * @module library.node.node_views.browser.stack
 */

"use strict";

/**
 * @class SvScrollView
 * @extends SvDomView
 * @classdesc SvScrollView scrolls its content view (the first subview).
 *
 * A content view whose node sticks to the bottom (a chat:
 * subviewsScrollSticksToBottom) gets an SvChatScroller, the one owner of
 * the scroll position — it follows growth, holds the reader's place, puts a
 * sent message at the top — and the "Continue to the latest" link. Other
 * scroll views are untouched by it.
 */
(class SvScrollView extends SvDomView {

    /**
     * @description Initializes the prototype slots for the SvScrollView
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {Boolean} sticksToBottom - Whether this view scrolls a chat
         * (its node's subviewsScrollSticksToBottom): it gets a chat scroller
         * and the continue link.
         * @category Configuration
         */
        {
            const slot = this.newSlot("sticksToBottom", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {SvChatScroller} chatScroller - The owner of the scroll
         * position, while this view scrolls a chat.
         * @category Scrolling
         */
        {
            const slot = this.newSlot("chatScroller", null);
            slot.setSlotType("SvChatScroller");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {SvScrollToBottomButton} scrollToBottomButton - The
         * "Continue to the latest" link, shown when the chat scroller says so.
         * @category UI
         */
        {
            const slot = this.newSlot("scrollToBottomButton", null);
            slot.setSlotType("SvScrollToBottomButton");
        }
    }

    /**
     * @description Initializes the SvScrollView
     * @returns {SvScrollView} The initialized SvScrollView instance
     * @category Initialization
     */
    init () {
        super.init();
        this.setDisplay("block");
        this.setPosition("relative");
        this.setTopPx(null);
        this.setMsOverflowStyle("none");
        this.setOverflow("-moz-scrollbars-none");
        this.setBackgroundColor("transparent");
        this.setIsRegisteredForBrowserDrop(true);
        return this;
    }

    /**
     * @description Releases the chat scroller's observers and listeners
     * BEFORE super detaches the element (removing listeners from a detached
     * element threw, 2026-10-07).
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Lifecycle
     */
    prepareToRetire () {
        this.removeChatScrolling();
        super.prepareToRetire();
        return this;
    }

    // --- drop delegation to content view ---

    /**
     * @description Delegates drop acceptance to the scroll content view.
     * This ensures drops anywhere in the scroll area (including empty
     * space below the content) are handled by the content view.
     * @param {Event} event - The drag/drop event.
     * @returns {boolean} Whether the content view accepts the drop.
     * @category Drop Handling
     */
    acceptsDrop (event) {
        const cv = this.scrollContentView();
        const result = cv && cv.acceptsDrop ? cv.acceptsDrop(event) : false;
        //console.log("SvScrollView: acceptsDrop: event:", event.type, "result:", result);
        return result;
    }

    /**
     * @description Delegates the drop event to the scroll content view.
     * @param {Event} event - The drop event.
     * @returns {boolean} Whether the drop was handled.
     * @category Drop Handling
     */
    onBrowserDrop (event) {
        const cv = this.scrollContentView();
        if (cv) {
            return cv.onBrowserDrop(event);
        }
        event.preventDefault();
        return false;
    }

    // --- view hierarchy ---

    /**
     * @description Returns the first subview as the scroll content view
     * @returns {SvDomView} The scroll content view
     * @category View Hierarchy
     */
    scrollContentView () {
        return this.subviews().first();
    }

    /**
     * @description Returns the first subview as the content view
     * @returns {SvDomView} The content view
     * @category View Hierarchy
     */
    contentView () {
        return this.subviews().first();
    }

    // --- setup ---

    /**
     * @description Sets whether this view scrolls a chat, starting the chat
     * scroller and the continue link the first time.
     * @param {Boolean} aBool
     * @returns {SvScrollView} The SvScrollView instance
     * @category Configuration
     */
    setSticksToBottom (aBool) {
        if (this._sticksToBottom !== aBool) {
            this._sticksToBottom = aBool;
            if (aBool && !this.chatScroller()) {
                this.setupScrollToBottomButton();
                this.setCssProperty("scrollbar-width", null); // the scroller's stylesheet decides (SvNavView.syncScrollbarVisibility defers)
                this.setCssProperty("scrollbar-color", null);
                this.setChatScroller(SvChatScroller.clone().setHost(this).attach());
            } else if (!aBool) {
                this.removeChatScrolling();
            }
        }
        return this;
    }

    /**
     * @description This view no longer scrolls a chat (a column reused for
     * another node): the scroller detaches (its spacer, listeners and
     * scrollbar rule go) and the continue link is removed.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Configuration
     */
    removeChatScrolling () {
        if (this.chatScroller()) {
            this.chatScroller().detach();
            this.setChatScroller(null);
        }
        if (this.scrollToBottomButton()) {
            this.scrollToBottomButton().element().remove();
            this.setScrollToBottomButton(null);
        }
        return this;
    }

    /**
     * @description Creates the continue link. Appended to the element
     * directly (not a subview) so contentView() stays the first subview;
     * position:sticky keeps it at the bottom of the viewport.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category UI
     */
    setupScrollToBottomButton () {
        if (!this.scrollToBottomButton()) {
            const button = SvScrollToBottomButton.clone();
            button.setScrollView(this);
            this.setScrollToBottomButton(button);
            this.element().appendChild(button.element());
        }
        return this;
    }

    // --- the chat scroller's host ---

    /**
     * @description The tiles' elements, in order (the chat scroller measures
     * them to keep the reader's place).
     * @returns {Array<Element>}
     * @category Chat Scrolling
     */
    tileElements () {
        const contentView = this.contentView();
        return contentView ? contentView.subviews().map(sv => sv.element()) : [];
    }

    /**
     * @description Whether following moves the view as content grows (the
     * node's hint; a chat whose replies are narrated says yes).
     * @returns {Boolean}
     * @category Chat Scrolling
     */
    followsGrowth () {
        const contentView = this.contentView();
        const node = contentView ? contentView.node() : null;
        return node ? node.subviewsScrollFollowsGrowth() : false;
    }

    /**
     * @description Whether a reply is being revealed now (the node's hint;
     * a conversation answers while a response is disclosed as it is spoken).
     * @returns {Boolean}
     * @category Chat Scrolling
     */
    isRevealing () {
        const contentView = this.contentView();
        const node = contentView ? contentView.node() : null;
        return node ? node.subviewsScrollIsRevealing() : false;
    }

    /**
     * @description A number that changes when a reply finishes or is shown
     * whole (the node's hint): a tap's hold ends then.
     * @returns {Number}
     * @category Chat Scrolling
     */
    replyMark () {
        const contentView = this.contentView();
        const node = contentView ? contentView.node() : null;
        return node ? node.subviewsScrollReplyMark() : 0;
    }

    /**
     * @description Shows or hides the continue link.
     * @param {Boolean} aBool
     * @returns {Boolean} whether that changed it
     * @category Chat Scrolling
     */
    setContinueLinkShown (aBool) {
        const button = this.scrollToBottomButton();
        if (!button || button.isButtonVisible() === aBool) {
            return false;
        }
        if (aBool) {
            button.showButton();
        } else {
            button.hideButton();
        }
        return true;
    }

    /**
     * @description The continue link was tapped.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Chat Scrolling
     */
    continueToLatest () {
        if (this.chatScroller()) {
            this.chatScroller().continueToLatest();
        }
        return this;
    }

}.initThisClass());
