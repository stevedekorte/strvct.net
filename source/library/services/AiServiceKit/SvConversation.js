/**
 * @module library.services.AiServiceKit
 */

"use strict";

/**
 * @class SvConversation
 * @extends SvJsonArrayNode
 * @classdesc Represents a conversation with messages and chat input functionality.
 * Extends SvJsonArrayNode so messages serialize as an array for cloud storage.
 */

(class SvConversation extends SvJsonArrayNode {
    /**
   * @description Initializes the prototype slots for the SvConversation class.
   * @category Initialization
   */
    initPrototypeSlots () {

        {
            const slot = this.newSlot("chatInputNode", null);
            slot.setSlotType("SvChatInputNode");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Boolean} chatInputHasSttButton - Whether the chat input has a speech-to-text button
     * @category UI
     */
        {
            const slot = this.newSlot("chatInputHasSttButton", false);
            slot.setSlotType("Boolean");
        }

        /**
     * @member {Boolean} chatInputHasNarrationButton - Whether the chat input has a narration toggle button
     * @category UI
     */
        {
            const slot = this.newSlot("chatInputHasNarrationButton", false);
            slot.setSlotType("Boolean");
        }

    }

    /**
   * @description Initializes the prototype properties for the SvConversation class.
   * @category Initialization
   */
    initPrototype () {
        this.addProtocol(SvConversationMessageDelegateProtocol); // its messages' delegate
        this.addProtocol(SvNarratedContentProtocol); // followed by its scroll view only while narrated here
        this.setCanDelete(true);
        this.setNodeCanEditTitle(true);
        this.setTitle("Untitled");
        this.setSubtitle("conversation");
        this.setNodeCanReorderSubnodes(false);
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(true);

        //this.setNodeFillsRemainingWidth(true);

        this.setSubnodeClasses([]);
        this.setNodeChildrenAlignment("flex-start"); // make the messages stick to the bottom
    }

    /**
   * @description Initializes a new SvConversation instance.
   * @category Initialization
   */
    init () {
        super.init();
        this.setupChatInputNode();
        this.setFooterNode(this.chatInputNode());
    }

    /**
   * @description SvJsonArrayNode.prepareSubnode forces canDelete(true) on
   * every added entry — the right default for inspector JSON arrays, wrong
   * for a transcript: it made live-added chat messages swipe-deletable while
   * the same messages after a reload (store rehydrate skips this path) were
   * not. Messages are never user-deletable; programmatic delete()s (draft
   * cleanup, history pruning) don't consult canDelete and are unaffected.
   * @param {SvNode} aSubnode - The message being added.
   * @returns {SvNode} The prepared subnode.
   * @category Subnode Management
   */
    prepareSubnode (aSubnode) {
        super.prepareSubnode(aSubnode);
        aSubnode.setCanDelete(false);
        return aSubnode;
    }

    setupChatInputNode () {
        const f = SvChatInputNode.clone();
        f.setCanDelete(false);
        f.setConversation(this);
        f.setHasValueButton(this.chatInputHasSttButton());
        f.setHasLeftButton(this.chatInputHasNarrationButton());
        this.setChatInputNode(f);
        return f;
    }

    /**
   * @description Handles chat edit value. To be overridden by subclasses.
   * @param {*} v - The value to be handled.
   * @category Event Handling
   */
    onChatEditValue (/*v*/) {
    // for subclasses to override
    }

    /*
  nodeFillsRemainingWidth () {
    return true;
  }
  */

    /**
   * @description Determines if subviews scroll sticks to bottom.
   * @returns {boolean} True if subviews scroll sticks to bottom.
   * @category UI
   */
    subviewsScrollSticksToBottom () {
        return true;
    }

    /**
     * Whether THIS conversation instance should execute AI tool
     * calls locally. Default true — single-player and host. App
     * subclasses can override to return false for client-side
     * mirror conversations (multiplayer guests) where running the
     * tools would fork the AI session: the client would execute
     * the host's tool calls in its own local aiChat, then build a
     * tool-call-results user message and fire requestResponse,
     * making the client run its own AI request that the host never
     * sees.
     * @category Tool calls
     */
    shouldProcessToolCalls () {
        return true;
    }

    /**
     * Hook: the assistant tool kit's send gate completed a pass with no
     * blocking tool work and no active response left — the moment when
     * "whether a message went out" becomes final. This is the ONLY signal a
     * conversation gets that silent tool work has finished, because finishing
     * it sends nothing: a turn made only of silent-success calls settles here
     * with didSendMessage false and nothing else to wake the AI. Subclasses
     * that defer a decision while tool work is in flight (e.g. an
     * auto-continue check) re-run it here. Default no-op.
     * @param {Boolean} didSendMessage - True if a tool-results / runtime-event
     * message was created by this pass.
     * @category Tool calls
     */
    onToolCallGateSettled (/*didSendMessage*/) {
        return this;
    }

    /**
     * @description Override SvJsonArrayNode.deserializeFromJson so that
     * subnodes reconstructed from cloud projection get their
     * `conversation` slot wired up. The base implementation appends
     * new subnodes directly to `this.subnodes()` (bypassing
     * `addSubnode`, which is where `setConversation(this)` would
     * normally fire). The `conversation` slot is intentionally not in
     * cloud JSON (it's a back-reference that would cause a serialize
     * cycle), so without this step the deserialized messages have
     * `conversation === null` and any view-layer code that calls
     * `this.conversation().session()` (as an app's message subclass
     * may) throws during the
     * first render.
     * @category Initialization
     */
    deserializeFromJson (json, filterName, jsonPathComponents = []) {
        super.deserializeFromJson(json, filterName, jsonPathComponents);
        this.subnodes().forEach((m) => {
            if (m && typeof m.setConversation === "function") {
                m.setConversation(this);
            }
        });
        return this;
    }

    /**
   * @description Performs final initialization tasks for the SvConversation instance.
   * @category Initialization
   */
    finalInit () {
        super.finalInit();
        if (!this.slotIsPendingMaterialization("subnodes")) {
            // when a subclass marks subnodes lazy, this wiring runs in
            // didMaterializeSlot instead — the messages don't exist yet here
            this.wireLoadedMessages();
        }
        this.setNodeCanAddSubnode(false);
        //this.setNodeFillsRemainingWidth(true);
        this.setNodeChildrenAlignment("flex-end");
        this.setCanDelete(true);
    }

    /**
   * @description Validates loaded messages and sets their conversation
   * back-pointer. Called from finalInit (eager subnodes) or on
   * materialization (lazy subnodes).
   * @category Initialization
   */
    wireLoadedMessages () {
        try {
            // assert(this.subnodeClasses().length > 0, this.svType() + " has no subnode classes");
            this.messages().forEach(m => {
                //assert(this.subnodeClasses().includes(m.thisClass()), m.svType() + " is not in " + JSON.stringify(this.subnodeClasses().map(c => c.svType())));
                if (!m.setConversation) {
                    throw new Error(m.svType() + " missing setConversation() ");
                }
            });
        } catch (error) {

            console.log(this.svType() + " wireLoadedMessages error: " + error.message);
            this.removeAllSubnodes();
        }

        this.messages().forEach(m => m.setConversation(this));
    }

    /**
     * @description Windowed-collection load hook (SvNode.loadWindowBefore).
     * When the messages are a windowed collection, neither finalInit nor the
     * lazy materialization hook sees them — each window's messages get their
     * conversation back-pointer here, as they would have from addSubnode.
     * @param {Array} elements - the messages just loaded
     * @category Initialization
     */
    didLoadWindow (elements) {
        super.didLoadWindow(elements);
        elements.forEach((m) => {
            if (m && typeof m.setConversation === "function") {
                m.setConversation(this);
            }
        });
        return this;
    }

    /**
   * @description Lazy-slot materialization hook (see ProtoClass). When a
   * subclass marks the subnodes slot lazy, the message wiring that finalInit
   * skipped runs here, at first access.
   * @param {Slot} aSlot - The slot that was materialized.
   * @category Initialization
   */
    didMaterializeSlot (aSlot) {
        super.didMaterializeSlot(aSlot);
        if (aSlot.name() === "subnodes") {
            this.wireLoadedMessages();
        }
    }

    /**
   * @description Gets all messages in the conversation.
   * @returns {Array} An array of message nodes.
   * @category Data Access
   */
    messages () {
        return this.subnodes();
    }

    /**
   * @description Clears all messages from the conversation.
   * @returns {SvConversation} The conversation instance.
   * @category Data Manipulation
   */
    clear () {
        this.subnodes().forEach(msg => {
            if (msg.shutdown) {
                try {
                    console.log(this.logPrefix(), " sending: " + msg.svType() + ".shutdown()");
                    msg.shutdown();
                } catch (error) {
                    console.error(this.logPrefix(), "Error shutting down message: " + error.message);
                    console.error(error.stack);
                }
            }
        });
        this.removeAllSubnodes();
        return this;
    }

    /**
   * @description Handles message updates.
   * @param {*} aMsg - The updated message.
   * @category Event Handling
   */
    onMessageUpdate (/*aMsg*/) {
    // e.g. sent by OpenAiMessage for things like streaming updates
    // can be useful for sharing the changes with other clients
    }

    // --- display lifetimes (Plans/Disappearing Messages) ---

    /**
   * @description Coalesced entry point: re-evaluates every message's display
   * expiry at end of cycle. Triggered by message-list changes (depth
   * policies), markResolvedNow (time policies), and the expiry timer.
   * @returns {SvConversation}
   * @category Display Lifetime
   */
    scheduleDisplayLifetimeSweep () {
        // NEXT cycle, not this one: the sweep itself mutates messages
        // (assigning lifetime policies, wasDisplayExpired transitions), which
        // can re-sort the subnode list → didChangeSubnodeList → back here
        // WHILE sweepDisplayLifetimes is the action being processed — and
        // same-cycle scheduling of the currently-processing action trips the
        // SvSyncScheduler loop detector. Next-cycle scheduling coalesces all
        // such re-triggers into one follow-up sweep, which settles: policies
        // are assigned at most once per message and transitions are consumed,
        // so the follow-up mutates nothing. (Lifetime timing is second-scale;
        // a one-cycle delay is immaterial.)
        this.scheduleMethodForNextCycle("sweepDisplayLifetimes");
        return this;
    }

    /**
   * @description Depth-based lifetimes ("after-messages-deep:N") change when
   * messages are appended or removed — re-derive at end of cycle.
   * @category Display Lifetime
   */
    didChangeSubnodeList () {
        super.didChangeSubnodeList();
        this.scheduleDisplayLifetimeSweep();
        return this;
    }

    /**
   * @description One pass over the messages: record expiry transitions and
   * arm ONE timer for the earliest pending time-based expiry. Never a timer
   * per message. Does not didUpdateNode — v1 hide is tag-only on the chat
   * tile, and a message notify bubbles to the conversation and storms the
   * column (cancelling in-flight image loads).
   * @returns {SvConversation}
   * @category Display Lifetime
   */
    sweepDisplayLifetimes () {
        const messages = this.messages();
        if (!messages) {
            // A scheduled sweep can outlive its conversation: an AI response
            // completing for a session deleted/shut down mid-request lands
            // here after teardown nulled the subnodes. Nothing to sweep.
            return this;
        }
        let nextExpiryTime = null;
        messages.forEach(m => {
            if (!m.isDisplayExpired) {
                return; // defensive: foreign subnode kinds
            }
            const expired = m.isDisplayExpired();
            if (expired !== m.wasDisplayExpired()) {
                m.setWasDisplayExpired(expired);
                // Tag-only hide: do NOT didUpdateNode. That bubbles to the
                // conversation (SvNode.didUpdateNode → parent) and rebuilds
                // the column, which bumps SvImageWellFieldTile's progressive
                // epoch and cancels in-flight blob loads — reopening a
                // session then showed a blank well where the scene image
                // should be. Chat tiles snap/fade progress tags themselves
                // (CSS on first paint, JS while live).
            }
            if (!expired) {
                const t = m.displayExpiryTime();
                if (t !== null && (nextExpiryTime === null || t < nextExpiryTime)) {
                    nextExpiryTime = t;
                }
            }
        });
        this.armDisplayLifetimeTimer(nextExpiryTime);
        return this;
    }

    /**
   * @description Arms (or clears) the conversation's single expiry timer.
   * @param {Number|null} nextExpiryTime - wall-clock ms of the earliest
   * pending expiry, or null for none.
   * @category Display Lifetime
   */
    armDisplayLifetimeTimer (nextExpiryTime) {
        if (this._displayLifetimeTimeoutId) {
            clearTimeout(this._displayLifetimeTimeoutId);
            this._displayLifetimeTimeoutId = null;
        }
        if (nextExpiryTime === null) {
            return this;
        }
        const delayMs = Math.max(0, nextExpiryTime - Date.now()) + 50; // small pad so the sweep lands past the boundary
        this._displayLifetimeTimeoutId = setTimeout(() => {
            this._displayLifetimeTimeoutId = null;
            this.sweepDisplayLifetimes();
        }, delayMs);
        return this;
    }

    /**
   * @description Handles message completion.
   * @param {*} aMsg - The completed message.
   * @category Event Handling
   */
    onMessageComplete (aMsg) {
    //super.onMessageComplete(aMsg);
        // a completion can expire "after-resolved-next-message" lifetimes on
        // EARLIER messages (the story visibly moved past them) — re-derive
        this.scheduleDisplayLifetimeSweep();
        this.chatInputNode().setValueIsEditable(true);
        // The anchored exchange is over once a user-visible response finishes
        // streaming — release the scroll anchor (drops the spare padding; the
        // reading position is still held) — a no-op when not anchored.
        if (aMsg.isResponse && aMsg.isResponse() && aMsg.isVisibleToUser && aMsg.isVisibleToUser()) {
            this.requestAnchorRelease();
        }
        if (aMsg.error() === null) {
            //const pmsg = aMsg.previousMessage()
            /*
      if (pmsg && pmsg.value() === this.summaryRequestPrompt()) {
        // it's a response to a summary request
        //this.removeSubnodes(aMsg.previousMessages())
      }
      */
            this.checkTokenCount();
        }
    }

    /**
   * @description Creates a new message of a specified class.
   * @param {*} msgClass - The class of the message to create.
   * @returns {*} A new message instance.
   * @category Data Manipulation
   */
    /**
   * @description Adds a message, stamping when it joined the conversation
   * (its timestamp) if it has none — how long a conversation sat idle is
   * read from these (lastActivityTime, and the gaps between messages).
   * Loaded messages keep what they stored; ones from before stamping have
   * none.
   * @param {SvConversationMessage} aMessage
   * @param {Number} anIndex
   * @returns {SvConversationMessage}
   * @category Data Manipulation
   */
    addSubnodeAt (aMessage, anIndex) {
        if (aMessage.timestamp && aMessage.timestamp() === null) {
            aMessage.setTimestamp(Date.now());
        }
        return super.addSubnodeAt(aMessage, anIndex);
    }

    /**
   * @description When the conversation was last active: its latest message
   * timestamp, or null when no message has one.
   * @returns {Number|null} ms since the epoch
   * @category Data Manipulation
   */
    lastActivityTime () {
        const stamps = this.messages().map(m => (m.timestamp ? m.timestamp() : null)).filter(t => Type.isNumber(t));
        return stamps.length > 0 ? Math.max(...stamps) : null;
    }

    newMessageOfClass (msgClass) {
        const m = msgClass.clone();
        m.setConversation(this);
        return m;
    }

    /**
   * @description Creates a new message and adds it to the conversation.
   * @returns {*} The new message instance.
   * @category Data Manipulation
   */
    newMessage () {
        const msgClass = this.subnodeClasses().first();
        const m = this.newMessageOfClass(msgClass);
        this.addSubnode(m);
        return m;
    }

    /**
   * @description Determines if the conversation accepts chat input.
   * @returns {boolean} True if chat input is accepted.
   * @category Input Handling
   */
    acceptsChatInput () {
        return true;
    }

    /**
   * @description The user tried to send while the input is blocked
   * (acceptsChatInput() is false). The input only greys out and beeps, which
   * says nothing about WHY — a subclass whose block the user can act on
   * (credits, a pending choice) overrides this to say so. Base: nothing.
   * @param {String} v - The text the user tried to send (kept in the input).
   * @category Input Handling
   */
    onRefusedChatInput (/*v*/) {
    }

    /**
   * @description Handles chat input value.
   * @param {*} v - The input value.
   * @category Input Handling
   */
    onChatInputValue (v) {
        if (!this.acceptsChatInput()) {
            console.warn(this.svType() + " does not accept chat input");
            return;
        }
        const m = this.newMessage();
        m.setContent(v);
        m.setIsComplete(true);
        this.requestAnchorOnMessage(m);
    //this.chatInputNode().setValueIsEditable(false)
    }

    /**
   * @description Sets whether chat input is enabled.
   * @param {boolean} aBool - True to enable chat input, false to disable.
   * @returns {SvConversation} The conversation instance.
   * @category Input Handling
   */
    setChatInputIsEnabled (aBool) {
        this.chatInputNode().setValueIsEditable(aBool);
        return this;
    }

    /**
   * @description Clears the input field.
   * @category Input Handling
   */
    clearInput () {
        // shouldn't need this as TextField has option to do this
    }

    /**
   * @description Finds a message with a specific ID.
   * @param {string} messageId - The ID of the message to find.
   * @returns {*} The message with the specified ID, or undefined if not found.
   * @category Data Access
   */
    messageWithId (messageId) {
        return this.messages().detect(msg => msg.messageId() === messageId);
    }

    /**
   * @description Creates a new message from JSON and adds it to the conversation.
   * @param {Object} msgJson - The JSON representation of the message.
   * @returns {*} The new message instance.
   * @category Data Manipulation
   */
    /*
    newMessageFromJson (msgJson) {
        const msg = SvConversationMessage.fromJsonArchive(msgJson);
        msg.setConversation(this);
        this.addSubnode(msg);
        return msg;
    }
    */

    /**
   * @description Updates an existing message or creates a new one from JSON.
   * @param {Object} msgJson - The JSON representation of the message.
   * @returns {*} The updated or new message instance.
   * @category Data Manipulation
   */

    /**
   * @description Handles a new message from an update. To be overridden by subclasses.
   * @param {*} newMsg - The new message.
   * @category Event Handling
   */
    onNewMessageFromUpdate (/*newMsg*/) {
        // for subclasses to override
    }

    // --- inline figures ---

    /**
   * @description The pictures placed inside a message's text (its
   * SvInlineFigureSourceProtocol answer); none here, for subclasses that
   * place pictures to override.
   * @param {SvConversationMessage} aMessage
   * @returns {Array} [{ key, afterSentence, alt, asyncSrc }]
   * @category Inline Figures
   */
    inlineFiguresForMessage (/*aMessage*/) {
        return [];
    }

    // --- anchor scroll ---

    /**
   * @description SvNarratedContentProtocol (SvScrollView.followsNarration):
   * whether this conversation is followed as it is narrated on this device:
   * its narration controller is on and plays here. When not, the view moves
   * only for the local user's send (a snap). An assistant's controller is on
   * while its voice toggle is, so an assistant is followed only while it
   * speaks; a conversation with no narration controller never is.
   * @returns {Boolean}
   * @category Scrolling
   */
    subviewsFollowNarration () {
        const controller = typeof this.narrationController === "function" ? this.narrationController() : null;
        if (!controller || typeof controller.isEnabled !== "function" || !controller.isEnabled()) {
            return false;
        }
        return typeof controller.playsHere !== "function" || controller.playsHere();
    }

    /**
   * @description Posts a requestAnchorScroll notification asking the view to scroll
   * the given message to the top of the viewport. This disengages auto-scroll
   * so the user can read at their own pace while new content grows below.
   * Posted only for a message the LOCAL user just sent from the chat input —
   * not when a turn starts — so another player's message, a roll or choice
   * answer, a deferred turn and error recovery never move this device's view.
   * @param {Object} aMessage - The message node to anchor at the top of the viewport, or null for top.
   * @category Scrolling
   */
    requestAnchorOnMessage (aMessage) {
        //console.log("[AnchorScroll] SvConversation.requestAnchorOnMessage() posting requestAnchorScroll, target:", aMessage ? aMessage.svType() : "null");
        this.postNoteNamed("requestAnchorScroll", aMessage);
    }

    /**
   * @description Posts a requestAnchorRelease notification asking the view to
   * disengage anchor mode (without moving the scroll position). Posted when a
   * user-visible response completes: the anchor exists to hold the reading
   * position WHILE the response streams; holding it afterwards makes every
   * later content mutation (e.g. a progressive image's preview frames) keep
   * re-pinning the viewport to the anchor point, fighting the user's scrolling.
   * @category Scrolling
   */
    requestAnchorRelease () {
        this.postNoteNamed("requestAnchorRelease");
    }

    // --- enable / disable input ---

}.initThisClass());
