"use strict";

/**
 * @module library.services.AiServiceKit
 */

/**
 * @class SvConversationMessage
 * @extends SvTextAreaField
 * @classdesc Represents a message in a conversation.
 */
(class SvConversationMessage extends SvTextAreaField {

    /**
   * Initialize prototype slots for the SvConversationMessage class.

   */
    initPrototypeSlots () {
        /**
     * @member {String} key - The key of the message (speaker name).
     * @category Data
     */
        {
            const slot = this.overrideSlot("key", null);
            slot.setShouldJsonArchive(true);
            slot.setCanInspect(true);
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {String} value - The value or content of the message.
     * @category Data
     */
        {
            const slot = this.overrideSlot("value", "");
            //slot.setInitValue("");
            slot.setIsBlobString(true); // a long message body spills to a text blob (Plans/Record Store §5)
            slot.setShouldJsonArchive(true);
            slot.setCanInspect(true);
            slot.setInspectorPath("Node/Field/Value");
            slot.setSlotType("String");
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {SvConversation} conversation - The conversation this message belongs to.
     * @category Relationship
     */
        {
            const slot = this.newSlot("conversation", null);
            slot.setCanInspect(false);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("SvConversation");
        }

        /**
     * @member {String} messageId - The unique identifier of the message.
     * @category Identification
     */
        {
            const slot = this.newSlot("messageId", null);
            slot.setShouldJsonArchive(true);
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setShouldStoreSlot(true);
            slot.setSlotType("String");
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {String} senderId - The identifier of the sender.
     * @category Identification
     */
        {
            const slot = this.newSlot("senderId", null);
            slot.setSlotType("String");
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setShouldStoreSlot(true);
            slot.setShouldJsonArchive(true);
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {String} inReplyToMessageId - The identifier of the message this is replying to.
     * @category Relationship
     */
        {
            const slot = this.newSlot("inReplyToMessageId", null);
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("duplicate");
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setSlotType("String");
            slot.setShouldJsonArchive(true);
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {Number} timestamp - The timestamp of the message.
     * @category Metadata
     */
        {
            const slot = this.newSlot("timestamp", null);
            slot.setCanInspect(true);
            slot.setDuplicateOp("duplicate");
            slot.setInspectorPath("SvConversationMessage");
            slot.setShouldStoreSlot(true);
            slot.setSlotType("Number");
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {Boolean} isComplete - Indicates if the message is complete.
     * @category State
     */
        {
            const slot = this.newSlot("isComplete", false);
            slot.setShouldJsonArchive(true);
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setShouldStoreSlot(true);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {Error} error - Any error associated with the message.
     * @category Error Handling
     */
        {
            const slot = this.newSlot("error", null);
            slot.setCanInspect(false);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Error");
        }

        /**
     * @member {Boolean} isVisibleToUser - Indicates if the message is visible to the user.
     * @category UI
     */
        {
            const slot = this.newSlot("isVisibleToUser", true);
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Boolean} keyIsVisible - Whether the speaker heading shows. Set
     * on the host at run time (the conversation hides it when a message is
     * added; an image message shows its status there), so it travels with the
     * message: a copy that receives its messages without adding them (a
     * replica's window) would otherwise show every one under "Narrator".
     * @category UI
     */
        {
            const slot = this.overrideSlot("keyIsVisible");
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Boolean} valueIsVisible - Whether the value shows (an image or
     * video message hides it while it generates); travels for the same reason.
     * @category UI
     */
        {
            const slot = this.overrideSlot("valueIsVisible");
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {String} displayLifetime - How long the message stays visible
     * to the user (Plans/Disappearing Messages): "keep" (default, never
     * expires), "after-messages-deep:N" (expires once ≥ N messages from the
     * conversation tail), "after-resolved-next-message" (expires once
     * resolved AND a later user-visible message completes — fully
     * structural, no clocks), or "after-resolved-seconds:N" (expires N
     * seconds after resolvedAt). Expiry itself is DERIVED locally per client from
     * this policy (see isDisplayExpired) — never stored or synced, so
     * multiplayer clients hide on their own clocks and late joiners load
     * directly into the correct end state. Note: distinct from
     * SvSummaryNode.hidePolicy (summary-field hiding) and from
     * resultRetentionPolicy (AI-visible history) — display is its own
     * retention axis.
     * @category Display Lifetime
     */
        {
            const slot = this.newSlot("displayLifetime", "keep");
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setSlotType("String");
            slot.setShouldStoreSlot(true);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Number} resolvedAt - Wall-clock ms timestamp of when this
     * message RESOLVED (roll settled, mechanical response completed) — the
     * shared anchor "after-resolved-seconds" policies count from. Stamped
     * explicitly by the flows that know what resolution means for their
     * message kind (see markResolvedNow); message completion alone does NOT
     * imply resolution (a roll request is complete long before it's rolled).
     * @category Display Lifetime
     */
        {
            const slot = this.newSlot("resolvedAt", null);
            slot.setCanInspect(true);
            slot.setInspectorPath("SvConversationMessage");
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(true);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Boolean} wasDisplayExpired - Transient last-known expiry
     * state, used by the conversation's sweep to detect transitions (so a
     * view refresh fires exactly once per expiry). Not stored.
     * @category Display Lifetime
     */
        {
            const slot = this.newSlot("wasDisplayExpired", false);
            slot.setCanInspect(false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Object} delegate - The delegate object for the message.
     * @category Delegate
     */
        {
            const slot = this.newSlot("delegate", null);
            slot.setSlotType("Object");
            slot.setCanInspect(false);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Action} deleteAction - The action to delete the message.
     * @category Action
     */
        {
            const slot = this.newSlot("deleteAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Delete");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setCanInspect(true);
            slot.setActionMethodName("delete");
        }

        {
            const slot = this.newSlot("markAsCompleteAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Mark as Complete");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setCanInspect(true);
            slot.setActionMethodName("markAsComplete");
        }

        /**
     * @member {Action} deleteFollowingMessagesAction - The action to delete following messages.
     * @category Action
     */
        {
            const slot = this.newSlot("deleteFollowingMessagesAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Delete Following Messages");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setCanInspect(true);
            slot.setActionMethodName("deleteFollowingMessages");
        }
    }

    /**
   * Initialize the prototype of the SvConversationMessage class.
   */
    initPrototype () {
        this.setNodeTileClassName("SvChatMessageTile");
        //this.setOverrideSubviewProto(this.nodeTileClass());
        this.setKeyIsVisible(true);
        this.setValueIsEditable(false);
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
        this.setCanDelete(false);
        this.addProtocol(SvReaderAttentionProtocol);
        this.addProtocol(SvInlineFigureSourceProtocol);
    }

    /**
   * Perform final initialization of the SvConversationMessage instance.
   */
    finalInit () {
        super.finalInit();
        this.createIdIfAbsent();
        this.setCanDelete(false);
    }

    /**
   * Chat messages request a compact tile: a one-line height so short
   * messages hug their text instead of sitting in SvFieldTile's 5em
   * minimum (SvChatMessageTile applies this as a true minimum — tiles
   * still grow with the content). A constant (not a slot fallback)
   * because SvViewableNode.finalInit() stamps 80 into the stored slot on
   * every load, so the stored value can never carry a per-node setting.
   * @returns {number} - The requested tile height in px
   * @category Layout
   */
    nodeMinTileHeight () {
        return 48;
    }

    nodeTilePaintsSelectionLook () {
        return false;
    }

    /**
   * Create a message ID if it doesn't exist.

   * @category Initialization
   */
    createIdIfAbsent () {
        if (!this.messageId()) {
            this.setMessageId(Object.newUuid());
        }
    }

    /**
   * Mark the message as complete.

   * @category Action
   */
    markAsComplete () {
        if (!this.isComplete()) {
            this.setIsComplete(true); // will send onMessageComplete
            //this.sendDelegateMessage("onMessageComplete");
        }
        return this;
    }

    requiresCompletionBeforeUserResponse () {
        return true;
    }

    // --- display lifetime (Plans/Disappearing Messages) ---

    /**
   * @description Stamps the resolution timestamp (idempotent — first stamp
   * wins) and asks the conversation to re-arm its expiry timer. Call from
   * the flow that knows what "resolved" means for this message kind: a roll
   * request when the result lands, a mechanical response when it completes.
   * @returns {SvConversationMessage}
   * @category Display Lifetime
   */
    markResolvedNow () {
        if (this.resolvedAt() === null) {
            this.setResolvedAt(Date.now());
            const conversation = this.conversation();
            if (conversation && conversation.scheduleDisplayLifetimeSweep) {
                conversation.scheduleDisplayLifetimeSweep();
            }
        }
        return this;
    }

    /**
   * @description Whether this message is past its display lifetime — DERIVED
   * locally from the policy, the message's distance from the conversation
   * tail, and resolvedAt. Never stored: multiplayer clients each derive it
   * on their own clock, and reloads land directly in the correct end state.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    /**
   * @description Master on/off switch for display-lifetime folding
   * (Plans/Disappearing Messages). When false, nothing ever expires.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    displayLifetimesEnabled () {
        return true;
    }

    /**
   * @description v1 slice: only complete narration-progress-only messages
   * expire, and only once a later player-visible follow-on has begun
   * (a <narration> or <table-talk> with text, even while still streaming)
   * or a later completed user line / choice exists. Stored displayLifetime
   * policies stay for later slices. Expiry does NOT fold into isVisible().
   * @returns {Boolean}
   * @category Display Lifetime
   */
    isDisplayExpired () {
        if (!this.displayLifetimesEnabled()) {
            return false;
        }
        if (!this.isComplete()) {
            return false;
        }
        if (!this.isNarrationProgressOnly()) {
            return false;
        }
        if (this.hasFollowOnContent()) {
            return false;
        }
        return this.hasCompletedFollowOnAfter();
    }

    /**
   * @description True when the content has a narration-progress tag and no
   * remaining user-facing prose once that tag (and other mechanical tags)
   * are stripped. Tool-only / think-only messages are not this — they stay
   * so tool-call handback remains readable.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    isNarrationProgressOnly () {
        const raw = this.content();
        if (typeof raw !== "string") {
            return false;
        }
        if (!/<narration-progress(?![\w-])/i.test(raw)) {
            return false;
        }
        return this.visibleTextWithoutProgress(raw).length === 0;
    }

    visibleTextWithoutProgress (raw) {
        const withoutProgress = raw.replace(/<narration-progress(?![\w-])[^>]*>[\s\S]*?<\/narration-progress>/gi, "");
        const tags = this.mechanicalTagNames().join("|");
        const withoutMechanical = withoutProgress
            .replace(new RegExp("<(" + tags + ")\\b[^>]*>[\\s\\S]*?<\\/\\1>", "gi"), "")
            .replace(/<!--[\s\S]*?-->/g, "");
        if (this.hasVisibleMediaMarkup(withoutMechanical)) {
            return " ";
        }
        return withoutMechanical
            .replace(/<[^>]+>/g, "")
            .replace(/&nbsp;/gi, " ")
            .trim();
    }

    hasVisibleMediaMarkup (html) {
        return /<(img|svg|video|picture|figure|canvas)\b/i.test(String(html || ""));
    }

    hasLaterUserVisibleCompleteMessage () {
        const conversation = this.conversation();
        if (!conversation || !conversation.messages) {
            return false;
        }
        const messages = conversation.messages();
        const index = messages.indexOf(this);
        if (index === -1) {
            return false;
        }
        for (let i = index + 1; i < messages.length; i++) {
            const m = messages[i];
            const visible = m.isVisibleToUser ? m.isVisibleToUser() : true;
            const complete = m.isComplete ? m.isComplete() : true;
            if (visible && complete) {
                return true;
            }
        }
        return false;
    }

    /**
   * @description Later visible message that is not itself progress-only
   * (narration, table-talk, a choice request, a user line, an image).
   * Unused by isDisplayExpired in the v1 slice (that waits for a
   * completed narration); kept for later kinds.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    hasLaterNonProgressVisibleMessage () {
        const conversation = this.conversation();
        if (!conversation || !conversation.messages) {
            return false;
        }
        const messages = conversation.messages();
        const index = messages.indexOf(this);
        if (index === -1) {
            return false;
        }
        for (let i = index + 1; i < messages.length; i++) {
            const m = messages[i];
            const visible = m.isVisibleToUser ? m.isVisibleToUser() : true;
            if (!visible) {
                continue;
            }
            if (m.isNarrationProgressOnly && m.isNarrationProgressOnly()) {
                continue;
            }
            return true;
        }
        return false;
    }

    /**
   * @description True when this complete message contains a non-empty
   * <narration> section. Empty or still-streaming narration does not count.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    hasCompletedNarration () {
        if (this.isComplete && !this.isComplete()) {
            return false;
        }
        return this.hasNarrationContent();
    }

    hasNarrationContent () {
        return this.hasTaggedVisibleContent("narration");
    }

    hasTableTalkContent () {
        return this.hasTaggedVisibleContent("table-talk");
    }

    hasTaggedVisibleContent (tagName) {
        const raw = this.content();
        if (typeof raw !== "string") {
            return false;
        }
        // (?![\\w-]) so <narration> does not match <narration-progress>.
        const closed = new RegExp("<" + tagName + "(?![\\w-])[^>]*>([\\s\\S]*?)</" + tagName + ">", "gi");
        let match = closed.exec(raw);
        while (match) {
            if (this.plainTextOf(match[1]).length > 0) {
                return true;
            }
            match = closed.exec(raw);
        }
        const open = new RegExp("<" + tagName + "(?![\\w-])[^>]*>([\\s\\S]*)$", "i");
        const streaming = raw.match(open);
        return !!(streaming && this.plainTextOf(streaming[1]).length > 0);
    }

    plainTextOf (html) {
        return String(html || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").trim();
    }

    hasFollowOnContent () {
        return this.hasNarrationContent() || this.hasTableTalkContent();
    }

    hasCompletedFollowOnContent () {
        return this.hasFollowOnContent();
    }

    /**
   * @description A later completed player-visible message that is not
   * more progress. Progress-only tiles leave once the story or the
   * table has actually moved on.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    hasCompletedNarrationAfter () {
        return this.hasCompletedFollowOnAfter();
    }

    hasCompletedFollowOnAfter () {
        const conversation = this.conversation();
        if (!conversation || !conversation.messages) {
            return false;
        }
        const messages = conversation.messages();
        const index = this.indexInMessages(messages);
        if (index === -1) {
            return false;
        }
        for (let i = index + 1; i < messages.length; i++) {
            const m = messages[i];
            const visible = m.isVisibleToUser ? m.isVisibleToUser() : true;
            if (!visible) {
                continue;
            }
            if (this.messageIsProgressScaffold(m)) {
                continue;
            }
            if (m.hasFollowOnContent && m.hasFollowOnContent()) {
                return true;
            }
            if (m.isComplete && m.isComplete()) {
                return true;
            }
        }
        return false;
    }

    messageIsProgressScaffold (message) {
        const raw = message.content && message.content();
        if (typeof raw !== "string" || !/<narration-progress(?![\w-])/i.test(raw)) {
            return false;
        }
        if (message.hasFollowOnContent && message.hasFollowOnContent()) {
            return false;
        }
        return true;
    }

    indexInMessages (messages) {
        const index = messages.indexOf(this);
        if (index !== -1) {
            return index;
        }
        const id = this.messageId && this.messageId();
        if (!id) {
            return -1;
        }
        return messages.indexOf(messages.detect(m => m.messageId && m.messageId() === id));
    }

    /**
   * @description Stored-policy engine (after-messages-deep, after-resolved-*).
   * Unused by isDisplayExpired in the v1 slice; kept so later kinds can
   * switch on without rewriting the predicates. Tests cover this directly.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    isExpiredByStoredPolicy () {
        const policy = this.displayLifetime();
        if (!policy || policy === "keep") {
            return false;
        }

        if (policy === "after-resolved-next-message") {
            if (!this.isDisplayResolved()) {
                return false;
            }
            return this.hasLaterUserVisibleCompleteMessage();
        }

        const n = Number(policy.split(":")[1]);
        if (!Number.isFinite(n)) {
            console.warn(this.svTypeId() + " invalid displayLifetime '" + policy + "'");
            return false;
        }

        if (policy.startsWith("after-messages-deep:")) {
            const conversation = this.conversation();
            if (!conversation || !conversation.messages) {
                return false;
            }
            const messages = conversation.messages();
            const index = messages.indexOf(this);
            if (index === -1) {
                return false;
            }
            return (messages.length - 1 - index) >= n;
        }

        if (policy.startsWith("after-resolved-seconds:")) {
            if (!this.isDisplayResolved()) {
                return false;
            }
            const resolvedAt = this.resolvedAt();
            if (resolvedAt === null) {
                return true;
            }
            return Date.now() >= resolvedAt + (n * 1000);
        }

        console.warn(this.svTypeId() + " unknown displayLifetime '" + policy + "'");
        return false;
    }

    /**
   * @description Whether this message has RESOLVED for display purposes.
   * Default: a resolvedAt stamp exists. Subclasses whose resolution is a
   * stored fact of their own override this (e.g. a roll request is resolved
   * iff it has a roll result) so messages resolved before stamping existed
   * still derive as resolved — the legacy branch of isDisplayExpired then
   * hides them on load instead of leaving them visible forever.
   * @returns {Boolean}
   * @category Display Lifetime
   */
    isDisplayResolved () {
        return this.resolvedAt() !== null;
    }

    /**
   * @description For "after-resolved-seconds" policies that are pending
   * (resolved but not yet expired): the wall-clock ms timestamp of expiry,
   * else null. The conversation's single timer arms for the earliest of
   * these.
   * @returns {Number|null}
   * @category Display Lifetime
   */
    displayExpiryTime () {
        const policy = this.displayLifetime();
        if (policy && policy.startsWith("after-resolved-seconds:") && this.resolvedAt() !== null) {
            const n = Number(policy.split(":")[1]);
            if (Number.isFinite(n)) {
                return this.resolvedAt() + (n * 1000);
            }
        }
        return null;
    }

    // --- error handling ---

    hasError () {
        return this.error() !== null;
    }

    didUpdateSlotError (/*oldValue, newValue*/) {
        this.sendDelegateMessage("onMessageError"); // the message itself (it passed `this` bare, which apply() spread to no arguments)
    }

    /**
   * Get the message this message is replying to.

   * @returns {SvConversationMessage|null} The message being replied to, or null if none.
   * @category Relationship
   */
    inReplyToMessage () {
        const id = this.inReplyToMessageId();
        if (id) {
            return this.conversation().messageWithId(id);
        }
        return null;
    }

    /**
   * Gets the JSON history for the request.

   * @returns {Array} An array of message JSON objects.
   * @category Data
   */
    jsonHistory () {
    // subclasses can override this to modify the history sent with the request
        const messages = this.visiblePreviousMessages();
        const conversation = this.conversation();
        // AI conversations collapse filed history episodes to their markers
        // (see SvAiConversation.composeJsonHistory); plain conversations map 1:1.
        let jsonHistory = conversation.composeJsonHistory
            ? conversation.composeJsonHistory(messages)
            : messages.map(m => m.messagesJson());
        if (conversation.onFilterJsonHistory) {
            jsonHistory = conversation.onFilterJsonHistory(jsonHistory);
        }
        return jsonHistory;
    }


    /**
   * Get the replies to this message.

   * @returns {Array} An array of messages that are replies to this message.
   * @category Relationship
   */
    replies () {
        const mid = this.messageId();
        return this.conversation().messages().select(m => m.inReplyToMessageId() === mid);
    }

    /**
   * Handle updates to the isComplete slot.

   * @param {*} oldValue - The old value of isComplete.
   * @param {*} newValue - The new value of isComplete.
   * @category State
   */
    didUpdateSlotIsComplete (oldValue, newValue) {
        if (newValue === true && this.conversation()) { // so not called during deserialization
            this.scheduleMethod("onComplete");
        }
    }

    shouldRequestResponseOnComplete () {
        return this.isUserMessage();
    }

    isUserMessage () {
        return this.role() === "user";
    }

    /**
   * Handle completion of the message.

   * @category State
   */
    onComplete () {
    // to be overridden by subclasses
        this.sendDelegateMessage("onMessageComplete");
        if (this.shouldRequestResponseOnComplete()) {
            // Conversation-level gate: a mirror/client conversation
            // should never drive the AI loop locally. Without this,
            // a projected-from-host user message (e.g. tool-call-
            // results) lands on the client, flips isComplete=true
            // via deserialize, and the chain here would call
            // requestResponse — making the client generate its own
            // AI replies that the host never sees. See
            // SvConversation.shouldProcessToolCalls().
            const conv = this.conversation();
            if (conv && typeof conv.shouldProcessToolCalls === "function" && !conv.shouldProcessToolCalls()) {
                return;
            }
            this.requestResponse();
        }
    }

    valueCanUserSelect () {
        return true;
    }

    /**
   * Check if the value is editable.

   * @returns {Boolean} True if the value is editable, false otherwise.
   * @category UI
   */
    valueIsEditable () {
        return this._valueIsEditable && !this.isComplete();
    }

    /**
   * Set whether to send in conversation.

   * @param {*} v - The value to set.
   * @category UI
   */
    setSendInConversation (/*v*/) {
    // no-op
    }

    /**
   * Get the content of the message.

   * @returns {String} The content of the message.
   * @category Data
   */
    content () {
        return this.value();
    }

    /**
   * Set the value of the message.

   * @param {String} s - The value to set.
   * @returns {SvConversationMessage} The SvConversationMessage instance.
   * @category Data
   */
    setValue (s) {
    //assert(Type.isString(s), this.svType() + " setValue() requires a string");
        super.setValue(s);
        this.directDidUpdateNode(); // so updates trigger UI refresh
        return this;
    }

    /**
   * Set the content of the message.

   * @param {String} s - The content to set.
   * @returns {SvConversationMessage} The SvConversationMessage instance.
   * @category Data
   */
    setContent (s) {
        this.setValue(s);
        const conversation = this.conversation();
        if (conversation && conversation.scheduleDisplayLifetimeSweep) {
            conversation.scheduleDisplayLifetimeSweep();
        }
        return this;
    }

    /**
   * The tag names whose tagged spans are mechanical scaffolding a human
   * reader never sees (reasoning, tool traffic). The vocabulary is owned by
   * the conversation (apps subclass their conversation and extend the list
   * with domain tags — a message-class category couldn't safely override a
   * method its own class defines); the message falls back to the framework
   * defaults when it has no conversation.

   * @returns {Array<String>} The tag names to strip from user-visible text.
   * @category User Projection
   */
    mechanicalTagNames () {
        const conv = (typeof this.conversation === "function") ? this.conversation() : null;
        if (conv && typeof conv.mechanicalTagNames === "function") {
            return conv.mechanicalTagNames();
        }
        return ["tool-call", "tool-call-result", "no-op"]; // keep in sync with SvAiConversation.mechanicalTagNames
    }

    /**
   * The user-facing projection of this message: what a human effectively
   * reads — content with mechanical tags (see mechanicalTagNames) and HTML
   * comments removed. The mirror of the AI-facing content used for requests.
   * Message subclasses that render as something other than their content
   * (e.g. a request tile with a prompt and options) override this to return
   * what their tile shows.

   * @returns {String} The user-visible text (may be empty for mechanical-only messages).
   * @category User Projection
   */
    contentVisibleToUser () {
        const raw = this.content();
        if (typeof raw !== "string") {
            return ""; // non-string content (JSON-valued messages) has no prose
        }
        const tags = this.mechanicalTagNames().join("|");
        return raw
            .replace(new RegExp("<(" + tags + ")\\b[^>]*>[\\s\\S]*?<\\/\\1>", "gi"), "")
            .replace(/<!--[\s\S]*?-->/g, "")
            .trim();
    }

    /**
   * The speaker label used when composing a user-view transcript (see
   * SvAiConversation.userVisibleTranscript). Generic default is the role;
   * apps override to their domain vocabulary (e.g. GAME / PLAYER).

   * @returns {String} The transcript speaker label.
   * @category User Projection
   */
    transcriptSpeakerLabel () {
        const role = this.role ? this.role() : null;
        return role ? role.toUpperCase() : "MESSAGE";
    }

    /**
   * Get the subtitle of the message.

   * @returns {String} The subtitle of the message.
   * @category UI
   */
    subtitle () {
        let s = this.content();
        const max = 40;
        if (s.length > max) {
            s = this.content().slice(0, max) + "...";
        }
        return this.speakerName() + "\n" + s;
    }

    /**
   * Get the speaker name.

   * @returns {String} The speaker name.
   * @category Data
   */
    speakerName () {
        return this.key();
    }

    /**
   * @description Whether this message waits for the reader to act
   * (SvReaderAttentionProtocol); a plain message does not.
   * @returns {Boolean}
   * @category Attention
   */
    nodeAsksForReaderAction () {
        return false;
    }

    /**
   * @description Whether this message is the same as another (SvReaderAttentionProtocol):
   * the same message id, so the host's copy that replaced a client's local
   * echo keeps the echo's pin and reading position.
   * @param {Object} aNode
   * @returns {Boolean}
   * @category Attention
   */
    nodeIsSameItemAs (aNode) {
        return aNode === this || (!!aNode && aNode.isKindOf(SvConversationMessage) && aNode.messageId() === this.messageId());
    }

    /**
   * @description Whether this message is followed like revealed text when it
   * appears (SvReaderAttentionProtocol); a plain message is not.
   * @returns {Boolean}
   * @category Attention
   */
    nodeIsFollowedWhenShown () {
        return false;
    }

    /**
   * @description The line shown while this message is off screen
   * (SvReaderAttentionProtocol); a plain message has none.
   * @returns {String|null}
   * @category Attention
   */
    nodeUnseenLabel () {
        return null;
    }

    /**
   * @description Pictures placed inside this message (SvInlineFigureSourceProtocol;
   * drawn by SvChatMessageTile.syncInlineFigures): its conversation's
   * inlineFiguresForMessage(), none without one.
   * @returns {Array} [{ key, afterSentence, alt, asyncSrc }]
   * @category Inline Figures
   */
    inlineFigures () {
        const conv = this.conversation ? this.conversation() : null;
        return conv ? conv.inlineFiguresForMessage(this) : [];
    }

    /**
   * Set the speaker name.

   * @param {String} s - The speaker name to set.
   * @returns {SvConversationMessage} The SvConversationMessage instance.
   * @category Data
   */
    setSpeakerName (s) {
        return this.setKey(s);
    }

    /**
   * Get visible previous messages.

   * @returns {Array} An array of visible previous messages.
   * @category Relationship
   */
    visiblePreviousMessages () {
    // subclasses should override for different behaviors
        return this.previousMessages();
    }

    /**
   * Get previous messages.

   * @returns {Array} An array of previous messages.
   * @category Relationship
   */
    previousMessages () {
        const msgs = this.conversation().messages();
        assert(msgs.includes(this));
        return msgs.before(this);
    }

    /**
   * Get previous messages including this message.

   * @returns {Array} An array of previous messages including this message.
   * @category Relationship
   */
    previousMessagesIncludingSelf () {
        const messages = this.previousMessages();
        messages.push(this);
        return messages;
    }

    /**
   * Get the previous message.

   * @returns {SvConversationMessage|null} The previous message or null if none.
   * @category Relationship
   */
    previousMessage () {
        const messages = this.conversation().messages();
        const i = messages.indexOf(this);
        if (i > -1) {
            return messages[i - 1];
        }
        return null;
    }

    /**
   * Get following messages.

   * @returns {Array} An array of following messages.
   * @category Relationship
   */
    followingMessages () {
        return this.conversation().messages().after(this);
    }

    /**
   * Get following messages including this message.

   * @returns {Array} An array of following messages including this message.
   * @category Relationship
   */
    followingMessagesIncludingSelf () {
        const messages = this.followingMessages();
        messages.unshift(this);
        return messages;
    }

    /**
   * Delete following messages.

   * @returns {SvConversationMessage} The SvConversationMessage instance.
   * @category Action
   */
    deleteFollowingMessages () {
        const messages = this.followingMessages();
        messages.forEach(m => m.delete());
        return this;
    }

    /**
   * Send the message.

   * @category Action
   */
    send () {
    }

    /**
   * Get the value error.

   * @returns {String|null} The error message or null if no error.
   * @category Error Handling
   */
    valueError () {
        const e = this.error();
        return e ? e.message : null;
    }

    /**
   * Handle value input.

   * @category UI
   */
    onValueInput () {
        this.requestResponse();
    }

    /**
   * Get the delegate.

   * @returns {Object} The delegate object.
   * @category Delegate
   */
    delegate () {
        if (!this._delegate) {
            return this.conversation();
        }
        return this._delegate;
    }

    /**
   * Clean up if the message is incomplete.
   * @category Maintenance
   */
    cleanupIfIncomplete () {
        // called on startup to clean up any incomplete messages
        // subclasses should override, as needed
    }

    /**
     * @description The messages this sends its delegate (sendDelegateMessage
     * warns on one the protocol does not declare).
     * @returns {Protocol}
     * @category Delegation
     */
    delegateProtocol () {
        return SvConversationMessageDelegateProtocol;
    }

}.initThisClass());
