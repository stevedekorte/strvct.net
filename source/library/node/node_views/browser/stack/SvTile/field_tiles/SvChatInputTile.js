/** * @module library.node.node_views.browser.stack.SvTile.field_tiles
 */

/** * @class SvChatInputTile
 * @extends SvChatMessageTile
 * @classdesc SvChatInputTile is a specialized tile for chat input functionality.


 */


"use strict";

(class SvChatInputTile extends SvChatMessageTile {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("inputStatusView", null); // the line above the input, while the node has a status
            slot.setSlotType("SvInputStatusView");
            slot.setAllowsNullValue(true);
        }
    }

    /**
     * @description A click in the text selects the tile: the caret it gave
     * stays, so the first click is enough to type.
     * @category Event
     */
    takeFocusOnSelect () {
        if (!this.valueView().element().contains(document.activeElement)) {
            super.takeFocusOnSelect();
        }
    }

    /**
     * @description What surrounds the text follows the node also while the
     * player types: only the text itself is theirs then (see below).
     * @returns {SvChatInputTile} The current instance.
     * @category Sync
     */
    syncAroundText () {
        this.syncInputButtons();
        const info = this.getFromNodeDelegate("inputStatus") || null;
        if (info) {
            this.shownInputStatusView().showInfo(info);
        } else if (this.inputStatusView()) {
            this.inputStatusView().stopWatchingWhetherSeen();
            this.contentView().removeSubview(this.inputStatusView());
            this.setInputStatusView(null);
        }
        this.setAttribute("data-input-mic", info ? info.mic : "off");
        return this;
    }

    shownInputStatusView () {
        if (!this.inputStatusView()) {
            const view = SvInputStatusView.clone().setInputNode(this.node());
            this.setInputStatusView(view);
            this.contentView().addSubview(view);
            view.watchWhetherSeen();
        }
        return this.inputStatusView();
    }

    /**
     * @description Value sync with a focused guard. While the user is
     * typing, the node's value legitimately lags the view (the view->node
     * sync is scheduled, not immediate) — so any didUpdateNode ripple
     * (AI streaming chunks, multiplayer message updates, presence ticks)
     * that re-synced this tile would overwrite the contenteditable with
     * STALE text, destroying the selection (cursor jumps to position 0)
     * and dropping just-typed characters. While focused, the view is the
     * source of truth — skip the value write, but still sync the
     * non-value aspects (editability follows acceptsChatInput).
     * Programmatic clears (send) set the node's one-shot
     * _forceValueViewSync flag to override.
     * @returns {SvChatInputTile} The current instance.
     * @category Sync
     */
    syncValueFromNode () {
        const node = this.node();
        const valueView = this.valueView();

        // Debug: when the chat input is gated, log what the model says we're
        // waiting on — so an input that "locks up" reports its reason instead of
        // silently disabling. The model owns the reason
        // (node.valueInputBlockingReason -> conversation.chatInputBlockingReason);
        // the view only reads + logs it. De-duped against the last logged reason
        // so we capture the full trace (including the reason CHANGING while still
        // disabled, e.g. AI-streaming -> pending roll) without per-sync spam.
        // Lives here (not the generic SvFieldTile) because this tile's focused
        // guard below can return before super runs.
        if (node && typeof node.valueInputBlockingReason === "function") {
            const reason = node.acceptsValueInput && node.acceptsValueInput() ? null : node.valueInputBlockingReason();
            if (reason && reason !== this._lastLoggedInputBlockReason) {
                console.log(this.logPrefix(), "chat input disabled — waiting on:", reason);
            }
            this._lastLoggedInputBlockReason = reason;
        }
        // The editor's placeholder (data-placeholder CSS, only visible while
        // empty): the node answers — WHY while blocked, the idle prompt while
        // accepting (SvChatInputNode.valuePlaceholderText). Written here too
        // because the focused guard below returns before the base sync.
        if (valueView && valueView.setPlaceholderText && node && typeof node.valuePlaceholderText === "function") {
            valueView.setPlaceholderText(node.valuePlaceholderText());
        }
        this.syncAroundText();
        const isFocused = valueView && typeof valueView.isFocused === "function" && valueView.isFocused();
        if (isFocused && node && !node._forceValueViewSync) {
            const nodeValue = this.visibleValue();
            const viewValue = (typeof valueView.value === "function") ? valueView.value() : null;
            if (nodeValue !== viewValue) {
                // Without the guard this write would have replaced the
                // editor's innerHTML mid-typing — text near-identical but
                // caret collapsed to position 0.
                console.log(this.logPrefix(), "skipped focused value sync (node lags view by", Math.abs(String(viewValue || "").length - String(nodeValue || "").length), "chars)");
            }
            if (valueView.setIsEditable) {
                valueView.setIsEditable(this.nodeValueIsEditable());
            }
            // CRITICAL: also refresh whether Enter can submit. The focused guard
            // returns before super.syncValueFromNode(), which is the only other place
            // that calls setCanHitEnter(). Without this, once the input holds focus
            // (it does after you send a message and throughout the AI reply), the
            // gate re-opening on completion never restores Enter — the input is
            // model-ready (acceptsChatInput() === true) but permanently can't send
            // until a reload. Unlike the value sync, this doesn't touch the editor's
            // text/caret, so it's safe inside the focus guard.
            if (valueView.setCanHitEnter && node.acceptsValueInput) {
                valueView.setCanHitEnter(node.acceptsValueInput());
            }
            return this;
        }
        if (node) {
            node._forceValueViewSync = false; // consume the one-shot flag
        }
        return super.syncValueFromNode();
    }


    // nodeMinTileHeight min-only application inherited from SvChatMessageTile.

    /**
     * @description The input is a CONTROL, not a selectable item: it holds
     * selection/focus almost permanently while chatting, so the theme's
     * selected/active state background painted the whole footer row as a
     * gray band. Apply theme styles normally, then keep the background
     * transparent in every state.
     * @returns {SvChatInputTile} The current instance.
     * @category Style
     */
    applyStyles () {
        super.applyStyles();
        this.contentView().setBackgroundColor("transparent");
        return this;
    }

    /**
     * @description Enter sent the input: times its way to the screen
     * (SvChatSendTiming reports a slow one).
     * @param {SvTextView} aView - the input's text view
     * @category Event
     */
    didInput (aView) {
        const handledAt = performance.now();
        super.didInput(aView);
        const enterAt = aView && aView.enterEventTimeStamp ? aView.enterEventTimeStamp() : null;
        SvChatSendTiming.clone().setEnterAt(enterAt || handledAt).setHandledAt(handledAt).setInputNode(this.node()).startWatching();
    }

    /**
     * @description Creates and configures the value view.
     * @returns {SvTextView} The configured value view.
     * @category UI
     */
    createValueView () {
        const v = super.createValueView();
        v.setElementClassName("SvChatInputTileValueView");

        v.setAllowsHtml(false);
        v.setWhiteSpace("pre-wrap");
        v.setMaxHeight("10em"); // growth limit (~7 lines); beyond this the editor scrolls

        v.setIsMultiline(true);
        v.setDoesInput(true);

        // Clear the editor synchronously on Enter (afterEnter, right after
        // the message is committed via didInput → onValueInput → send).
        // Previously the only clear was send()'s setValue("") + a SCHEDULED
        // model→view sync; the focused guard (syncValueFromNode above)
        // skips value writes while the input is focused, so that scheduled
        // clear was unreliable — the input often kept the just-sent text.
        // doesClearOnReturn is the framework's purpose-built, synchronous,
        // focus-independent clear for exactly this case.
        v.setDoesClearOnReturn(true);

        v.setDoesHoldFocusOnReturn(true);
        // NOT "fit-content": in CSS, min-height beats max-height, so a
        // fit-content minimum would defeat the 10em growth cap above.
        v.setMinHeight("1em");
        //v.setDoesInput(true);
        return v;
    }

}.initThisClass());
