/**
 * @module library.services.AiServiceKit
 */

/**
 * @class SvChatInputNode
 * @extends SvTextAreaField
 * @classdesc SvChatInputNode for handling chat input functionality.
 */
(class SvChatInputNode extends SvTextAreaField {
    /**
   * Initialize prototype slots
   * @private
   * @category Initialization
   */
    initPrototypeSlots () {
    /**
     * @member {Object} conversation - The conversation object
     * @category SvConversation
     */
        {
            const slot = this.newSlot("conversation", null);
            slot.setInspectorPath("");
            slot.setSyncsToView(true);
            slot.setSlotType("Object");
        }

        /**
     * @member {Boolean} hasValueButton - Indicates if the node has a value button
     * @category UI
     */
        {
            const slot = this.newSlot("hasValueButton", false);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
     * @member {Boolean} isMicOn - Indicates if the microphone is on
     * @category Audio
     */
        {
            const slot = this.newSlot("isMicOn", false);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
     * @member {Boolean} hasLeftButton - Indicates if the node has a left button
     * @category UI
     */
        {
            const slot = this.newSlot("hasLeftButton", false);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
     * @member {Boolean} isLeftButtonOn - Indicates if the left button is in the "on" state
     * @category UI
     */
        {
            const slot = this.newSlot("isLeftButtonOn", false);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
     * @member {String} leftButtonIconName - Icon name for the left button
     * @category UI
     */
        {
            const slot = this.newSlot("leftButtonIconName", null);
            slot.setSlotType("String");
            slot.setSyncsToView(true);
        }

        /**
     * @member {Array} inputButtons - more icon buttons beside the input, after
     * the left button: { id, iconName, isOn, title } each, and optionally
     * placement "end" (after the text instead of before it) and label (words
     * in place of the icon; shortLabel where there is little room). A click
     * reaches the conversation's onClickChatInputButton(id). Set by the
     * conversation; never stored.
     * @category UI
     */
        {
            const slot = this.newSlot("inputButtons", null);
            slot.setSlotType("Array");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
        }

        /**
     * @member {Object} inputStatus - what the input does besides taking text
     * (a microphone that is on, a sentence about to be sent), shown in a line
     * above it, or null for no line: { text, shortText (where there is little
     * room), mic: "live" | "speaking" | "muted" | "off", actions: [{ id,
     * label }] }. An action's click reaches the conversation's
     * onClickChatInputButton(id). Set with showInputStatus(); never stored.
     * @category UI
     */
        {
            const slot = this.newSlot("inputStatus", null);
            slot.setSlotType("JSON Object");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
        }

        /**
     * @member {Boolean} isInputStatusSeen - whether that line is on screen
     * (the view says): not while the input is collapsed or its column is away.
     * @category UI
     */
        {
            const slot = this.newSlot("isInputStatusSeen", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Boolean} isCollapsibleRegion - opt-in: whether this input row
     * gets an edge handle (see SvCollapsibleRegionProtocol). Off by default;
     * a conversation that wants a collapsible input enables it in its
     * setupChatInputNode override. Never stored.
     * @category Collapsible Region
     */
        {
            const slot = this.newSlot("isCollapsibleRegion", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Boolean} isRegionExpanded - per-device presentation state:
     * whether the input row is currently shown. A session always starts
     * expanded (never stored — collapsing is a reading-mode gesture, not a
     * preference).
     * @category Collapsible Region
     */
        {
            const slot = this.newSlot("isRegionExpanded", true);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
        }

    /*
    {
      const slot = this.newSlot("sttSession", null);
    }
    */
    }

    /**
   * Initialize the prototype
   * @private
   * @category Initialization
   */
    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);

        this.setNodeTileClassName("SvChatInputTile");
        this.setKeyIsVisible(false);
        this.setValue("");
        this.setCanDelete(true);

        this.addProtocol(SvCollapsibleRegionProtocol);
    }

    // --- SvCollapsibleRegionProtocol (the edge pill above the input row) ---

    /**
   * @description Whether the input row is currently shown. Part of
   * SvCollapsibleRegionProtocol.
   * @returns {Boolean}
   * @category Collapsible Region
   */
    isExpanded () {
        return this.isRegionExpanded();
    }

    /**
   * @description Collapses or restores the input row (a per-device
   * reading-mode gesture — the pill on the boundary brings it back).
   * @returns {SvChatInputNode}
   * @category Collapsible Region
   */
    toggleExpanded () {
        this.setIsRegionExpanded(!this.isRegionExpanded());
        this.didUpdateNode();
        // The nav COLUMN owns the collapse (flex + fade), and it syncs from
        // its own node — the conversation — not from this footer node. Nudge
        // it, the same way the TV band nudges on fold-mode changes.
        const conversation = this.conversation();
        if (conversation && conversation.didUpdateNode) {
            conversation.didUpdateNode();
        }
        return this;
    }

    collapsibleAxis () {
        return "vertical";
    }

    /**
   * @description The handle exists only for conversations that opted in via
   * setIsCollapsibleRegion(true).
   * @returns {Boolean}
   * @category Collapsible Region
   */
    showsEdgeHandle () {
        return this.isCollapsibleRegion();
    }

    collapsibleRegionLabel () {
        return "Message box";
    }

    /*
    didUpdateSlotValue (oldValue, newValue) {
        super.didUpdateSlotValue(oldValue, newValue);
        return this;
    }
    */

    /**
   * The chat input requests a compact tile: a one-line height so the tile
   * hugs the input text instead of sitting in SvFieldTile's 5em minimum.
   * A constant (not a slot fallback) because SvViewableNode.finalInit()
   * stamps 80 into the stored slot on every load, so the stored value can
   * never carry a meaningful per-node setting. SvChatInputTile applies this
   * as a true minimum — the tile still grows with multiline text.
   * @returns {number} - The requested tile height in px
   * @category Layout
   */
    nodeMinTileHeight () {
        return 48;
    }

    /**
   * Set the value of the chat input
   * @param {string} v - The value to set
   * @returns {SvChatInputNode} - Returns this instance
   * @category Input
   */
    setValue (v) {
        assert(Type.isString(v), this.svType() + " setValue() requires a string");
        super.setValue(v);
        return this;
    }

    /**
   * Handle the event when the value is edited
   * @param {Object} valueView - The view object
   * @category Event Handling
   */
    onDidEditValue (valueView) {
        // Read the LIVE view value, not this.value(): onDidEdit only
        // SCHEDULES the view->node sync before calling this hook, so the
        // node's own value lags one edit behind. Reading the stale value
        // meant the final deletion reported the previous (non-empty) text
        // — typing-draft delete-all never fired and the "<name>: …"
        // placeholder stuck on every other participant's screen.
        const v = (valueView && typeof valueView.value === "function") ? valueView.value() : this.value();
        this.conversation().onChatEditValue(v);
        // The Enter gate can be CONTENT-dependent (acceptsChatInputForText —
        // e.g. party-chat drafts are sendable while the AI is busy), so each
        // edit re-evaluates it. The tile's focused-sync guard refreshes
        // canHitEnter without touching the editor's text or caret.
        this.scheduleSyncToView();
    }

    /**
   * Check if the node accepts value input
   * @returns {boolean} - Returns true if the node accepts value input
   * @category Input
   */
    acceptsValueInput () {
        const c = this.conversation();
        if (!c) {
            return false;
        }
        // Content-aware when the conversation supports it: some messages
        // (e.g. party chat that never touches the AI loop) are sendable even
        // while the AI is busy. The conversation owns that judgment.
        if (typeof c.acceptsChatInputForText === "function") {
            return c.acceptsChatInputForText(this.value());
        }
        return c.acceptsChatInput();
    }

    /**
   * The placeholder shown while the input is empty: while input is blocked,
   * WHY (valueInputBlockingHint — "Out of credits…", "Waiting for the host…"),
   * right where the user tries to act; while it accepts, the idle prompt
   * ("What do you do?"). One answer for every view path that writes the
   * placeholder — a tile that wrote the hint and then the idle text (its base
   * sync) showed "What do you do?" on a blocked input (2026-09-29).
   * The conversation owns both wordings; null shows no placeholder.
   * @returns {String|null}
   * @category Input
   */
    valuePlaceholderText () {
        const hint = this.acceptsValueInput() ? null : this.valueInputBlockingHint();
        return hint || this.idlePlaceholderText();
    }

    /**
   * The idle placeholder: what the input invites while it accepts text.
   * @returns {String|null}
   * @category Input
   */
    idlePlaceholderText () {
        const c = this.conversation();
        return (c && typeof c.chatInputPlaceholder === "function") ? c.chatInputPlaceholder() : null;
    }

    /**
   * Diagnostic: why this input is currently refusing input (acceptsValueInput()
   * is false), or null when it accepts. Delegates to the conversation, which owns
   * the gating decision; the field tile reads this to log what we're waiting on at
   * the moment it disables the input.
   * @returns {String|null} - The blocking reason, or null if input is accepted.
   * @category Input
   */
    valueInputBlockingReason () {
        const c = this.conversation();
        return (c && typeof c.chatInputBlockingReason === "function") ? c.chatInputBlockingReason() : null;
    }

    /**
   * User-facing counterpart of valueInputBlockingReason: a short friendly
   * line the input tile shows as placeholder text while input is blocked
   * ("Waiting for the host to return…"). Null means no placeholder. The
   * conversation curates the wording (chatInputBlockingHint); the machine
   * reason above stays for console diagnostics.
   * @returns {String|null}
   * @category Input
   */
    valueInputBlockingHint () {
        const c = this.conversation();
        return (c && typeof c.chatInputBlockingHint === "function") ? c.chatInputBlockingHint() : null;
    }

    /**
   * Handle the value input event
   * @param {Object} changedView - The changed view object
   * @category Event Handling
   */
    onValueInput (/*changedView*/) {
        if (this.value()) {
            // now that we support shift-return, we'll need to convert returns to <br> tags
            const v = this.value().replace(/\n/g, "<br>");
            this.setValue(v);
            this.send();
        }
    }

    /**
   * Enter was pressed while the input refuses it (acceptsValueInput() is
   * false). The conversation may explain why; the text is kept.
   * @param {String} v - The text the user tried to send
   * @category Event Handling
   */
    onRefusedValueInput (v) {
        const c = this.conversation();
        if (c && typeof c.onRefusedChatInput === "function") {
            c.onRefusedChatInput(v);
        }
    }

    /**
   * Send the chat input value
   * @category Communication
   */
    send () {
        const v = this.value();
        const accepted = this.conversation().onChatInputValue(v);
        if (accepted === false) {
            // Refused (e.g. AI busy): keep the typed text so nothing is lost —
            // the user can send it when the gate reopens.
            return;
        }
        this.setValue("");
        // The input view is still focused after Enter; the tile's focused
        // guard (SvChatInputTile.syncValueFromNode) would normally refuse
        // to overwrite a focused editor — this one-shot flag authorizes
        // the post-send clear.
        this._forceValueViewSync = true;
        this.scheduleSyncToView();
    }

    /**
   * Adds or updates an input button (by its id), so the view shows it.
   * @param {Object} info - { id, iconName, isOn, title }
   * @returns {SvChatInputNode}
   * @category UI
   */
    setInputButton (info) {
        const existing = (this.inputButtons() || []).find(b => b.id === info.id);
        if (existing && JSON.stringify(existing) === JSON.stringify(info)) {
            return this; // unchanged: no view sync
        }
        const others = (this.inputButtons() || []).filter(b => b.id !== info.id);
        this.setInputButtons(others.concat([Object.assign({}, info)]));
        return this;
    }

    removeInputButton (id) {
        if (!(this.inputButtons() || []).some(b => b.id === id)) {
            return this;
        }
        this.setInputButtons((this.inputButtons() || []).filter(b => b.id !== id));
        return this;
    }

    /**
   * Shows a line above the input, or none (see inputStatus).
   * @param {Object|null} info
   * @returns {SvChatInputNode}
   * @category UI
   */
    showInputStatus (info) {
        if (JSON.stringify(info) !== JSON.stringify(this.inputStatus())) {
            this.setInputStatus(info); // unchanged: no view sync
        }
        return this;
    }

    /**
   * An input button was clicked: tells the conversation which.
   * @param {String} id
   * @category Event Handling
   */
    onClickInputButton (id) {
        if (this.conversation() && this.conversation().onClickChatInputButton) {
            this.conversation().onClickChatInputButton(id);
        }
    }

    /**
   * Handles click on the left button by delegating to the conversation.
   * @category Event Handling
   */
    onClickLeftButton () {
        if (this.conversation() && this.conversation().onClickChatLeftButton) {
            this.conversation().onClickChatLeftButton();
        }
    }

}.initThisClass());
