/**
 * @module library.node.node_views.browser.stack.SvTile.field_tiles
 */

"use strict";

/**
 * @class SvInputStatusView
 * @extends SvDomView
 * @classdesc The line above a chat input that says what the input is doing
 * besides taking text (SvChatInputNode.inputStatus): a microphone that is
 * on, a sentence about to be sent. A small microphone with moving bars, the
 * words, and up to two buttons. Its height is the same in every state, so the
 * input and the chat above don't move as the words change. Tells the node
 * whether it is on screen, so an app can say it elsewhere when it is not.
 * Themed by tokens (field_tiles/_css.css).
 */
(class SvInputStatusView extends SvDomView {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("inputNode", null);
            slot.setSlotType("SvChatInputNode");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("textView", null);
            slot.setSlotType("SvDomView");
        }
        {
            const slot = this.newSlot("buttonsView", null);
            slot.setSlotType("SvDomView");
        }
        {
            const slot = this.newSlot("shownActionsKey", ""); // the buttons are rebuilt only when they change: a tap must not lose its button
            slot.setSlotType("String");
        }
        {
            const slot = this.newSlot("seenObserver", null);
            slot.setSlotType("IntersectionObserver");
            slot.setAllowsNullValue(true);
        }
    }

    init () {
        super.init();
        this.setElementClassName("SvInputStatusView");
        this.addSubview(SvDomView.clone().setElementClassName("SvInputStatusMic")).setAttribute("aria-hidden", "true");
        this.setTextView(this.addSubview(SvDomView.clone().setElementClassName("SvInputStatusText")));
        this.textView().setAriaRole("status"); // announced when the words change, not as the bars move
        this.setButtonsView(this.addSubview(SvDomView.clone().setElementClassName("SvInputStatusButtons")));
        return this;
    }

    /**
     * @description Shows the node's status.
     * @param {Object} info - see SvChatInputNode.inputStatus
     * @returns {SvInputStatusView}
     * @category Showing
     */
    showInfo (info) {
        this.setAttribute("data-mic", info.mic || "off");
        this.syncText(info);
        this.syncActions(info.actions || []);
        return this;
    }

    syncText (info) {
        const element = this.textView().element();
        const spans = info.shortText ? [["SvInputStatusLong", info.text], ["SvInputStatusShort", info.shortText]] : [["", info.text]];
        const key = JSON.stringify(spans);
        if (element.dataset.key === key) {
            return;
        }
        element.dataset.key = key;
        element.replaceChildren(...spans.map(([className, text]) => {
            const span = document.createElement("span");
            span.className = className;
            span.textContent = text;
            return span;
        }));
    }

    syncActions (actions) {
        const key = JSON.stringify(actions);
        if (key === this.shownActionsKey()) {
            return;
        }
        this.setShownActionsKey(key);
        this.buttonsView().element().replaceChildren(...actions.map(action => this.newButtonElementFor(action)));
    }

    /**
     * @description A native button: it leaves the caret in the input, and
     * our tap gestures are paused for as long as that is being edited.
     * @param {Object} action - { id, label }
     * @returns {Element}
     * @category Showing
     */
    newButtonElementFor (action) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = action.label;
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => this.inputNode().onClickInputButton(action.id));
        return button;
    }

    // --- whether it is on screen ---

    watchWhetherSeen () {
        if (!this.seenObserver()) {
            const observer = new IntersectionObserver((entries) => this.inputNode().setIsInputStatusSeen(entries[entries.length - 1].isIntersecting));
            observer.observe(this.element());
            this.setSeenObserver(observer);
        }
        return this;
    }

    stopWatchingWhetherSeen () {
        if (this.seenObserver()) {
            this.seenObserver().disconnect();
            this.setSeenObserver(null);
            this.inputNode().setIsInputStatusSeen(false);
        }
        return this;
    }

    prepareToRetire () {
        this.stopWatchingWhetherSeen();
        super.prepareToRetire();
        return this;
    }

}.initThisClass());
