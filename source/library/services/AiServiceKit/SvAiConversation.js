"use strict";

/**
 * @module library.services.AiServiceKit
 */

/**
 * @class SvAiConversation
 * @extends SvConversation
 * @classdesc Represents an AI conversation. It adds state for:
 *  - chat model
 *  - ai speaker name
 *  - token count
 *  - response message class
 *
 * Delgates:
 *  - prompt delegate (to get the system prompt)
 *  - tag delegate (to send tag messages to the client)
 *  - client state delegate (to read and write client state)
 *
 * History:
 *  - jsonHistoryString (stringified json of the chat history)
 *
 * Tools:
 *  - assistantApiCalls (list of tool apis available to the assistant)
 *
 */

(class SvAiConversation extends SvConversation {

    /**
   * @description Initializes the prototype slots for the SvAiConversation class.
   * @category Initialization
   */
    initPrototypeSlots () {

        /**
     * @member {SvAiChatModel} chatModel - Reference to SvAiChatModel
     * @category Configuration
     */
        {
            const slot = this.newSlot("chatModel", null);
            slot.setSlotType("SvAiChatModel");
        }

        /**
     * @member {Boolean} hasShownNoChatModelWarning - one-shot guard so the
     * "no chatModel — using default" fallback warning logs at most once per
     * conversation instead of on every chatModel() access.
     * @category Configuration
     */
        {
            const slot = this.newSlot("hasShownNoChatModelWarning", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {SvAiResponseMessage} responseMsgClass - Class for response messages
     * @category Configuration
     */
        {
            const slot = this.newSlot("responseMsgClass", null);
            slot.setSlotType("SvAiResponseMessage class");
        }

        /**
     * @member {Number} tokenCount - Sum of tokens of all messages. A null value means we need to update the token count. We set to null on each new message so we can lazy update the token count.
     * @category State
     */
        {
            const slot = this.newSlot("tokenCount", 0);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }

        /**
     * @member {SvAiService} service - Pointer to SvAiService instance
     * @category Configuration
     */
        {
            const slot = this.newSlot("service", null);
            slot.setSlotType("SvAiService");
        }

        /**
     * @member {String} aiSpeakerName - Name of the AI speaker
     * @category Configuration
     */
        {
            const slot = this.newSlot("aiSpeakerName", null);
            slot.setSlotType("String");
        }

        /**
     * @member {Object} tagDelegate - Delegate to receive tag messages from responses.
     * @category Delegates
     */
        {
            const slot = this.newSlot("tagDelegate", null);
            slot.setSlotType("Object");
        }

        /**
     * @member {Object} assistedObject - Delegate to receive getJson, asRootJsonSchemaString, assistantPromptString messages
     * @category Delegates
     */
        {
            const slot = this.newSlot("assistedObject", null);
            slot.setSlotType("Object");
        }

        /**
     * @member {Object} promptDelegate - Delegate from which we get the system prompt for the conversation.
     * @category Delegates
     */
        {
            const slot = this.newSlot("promptDelegate", null); // on start, we send a systemPromptString message to the delegate.
            slot.setSlotType("Object");
        }

        /**
     * @member {String} jsonHistoryString - The JSON history string of the conversation.
     * @category State
     */
        {
            const slot = this.newSlot("jsonHistoryString", null);
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setCanInspect(false);
        }

        /**
     * @member {SvAiMessage} deferredTurnRequestMessage - Parallel-turn guard.
     * Turn triggers are independent (a completed user message, a tool-results
     * message, a runtime-event wake) and can fire while a response is already
     * streaming; unchecked, that starts two AI turns from the same history
     * point (observed: the adventure opening narrated twice in parallel).
     * A request made while a response is active parks its message here —
     * latest wins, since the AI reads full history and one turn covers every
     * trigger — and fires when the send gate settles. Transient by design:
     * a reload's load hygiene handles any leftovers.
     * @category State
     */
        {
            const slot = this.newSlot("deferredTurnRequestMessage", null);
            slot.setSlotType("SvAiMessage");
        }

        /**
     * @member {SvAssistantToolKit} assistantToolKit - The tool kit for the assistant.
     * @category Configuration
     */
        {
            const slot = this.newSlot("assistantToolKit", null);
            slot.setFinalInitProto(SvAssistantToolKit);
            slot.setCanInspect(true);
        }

        /**
     * @member {SvAiConversationHistory} history - The push-ordered stack of filed episodes
     * (see pushHistory). NOT a subnode — the conversation's subnodes are its messages.
     * @category History
     */
        {
            const slot = this.newSlot("history", null);
            slot.setSlotType("SvAiConversationHistory");
            slot.setFinalInitProto(SvAiConversationHistory);
            slot.setShouldStoreSlot(true);
            slot.setIsInCloudJson(true);
            slot.setCanInspect(true);
            slot.setInspectorPath(this.svType());
        }

        /**
     * @member {SvAnchoredEphemeralBlock} anchoredEphemeralBlock - The
     * never-stored block (anchoredEphemeralText) as a provider last accepted
     * it, and where: requests keep it there while its text is unchanged and
     * they go to the same model (placeAnchoredEphemeralBlock). Set only by
     * commitAnchoredEphemeralBlock — composing a request never changes it. Memory only: not stored, not in cloud
     * JSON, not in any schema — after a reload there is none, and the block
     * is placed fresh at the end.
     * @category Request Composition
     */
        {
            const slot = this.newSlot("anchoredEphemeralBlock", null);
            slot.setSlotType("SvAnchoredEphemeralBlock");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setIsInJsonSchema(false);
            slot.setIsInCloudJson(false);
        }

        this.initPrototypeToolSlots();
    }

    initPrototype () {
        this.setSubnodeClasses([SvAiMessage]);
        this.setResponseMsgClass(SvAiParsedResponseMessage);

        //this.setNodeMinTileWidth(500);
        //this.setNodeCanEditColumnWidth(true);

        this.setNodeFillsRemainingWidth(true);
        this.setNodeCanEditColumnWidth(false);
        this.setNodeMinTileWidth(600);
    }

    finalInit () {
        super.finalInit();

        // careful - could potentially override descendant initPrototype
        this.setNodeFillsRemainingWidth(true);
        this.setNodeCanEditColumnWidth(false);
        this.setNodeMinTileWidth(600);

        this.setTagDelegate(this); // needed to get tool calls
        this.assistantToolKit().setConversation(this); // TODO: replace with nodeOwner
        this.setResponseMsgClass(SvAiParsedResponseMessage);

        if (!this.slotIsPendingMaterialization("subnodes")) {
            // lazy subnodes run this in didMaterializeSlot instead — the
            // messages don't exist yet here (see the errorRecovery category)
            this.runLoadHygiene();
        }
    }

    didInit () {
        super.didInit();
        //this.assistantToolKit().toolDefinitions().addToolsForInstance(this); // add any tools defined in the conversation
        return this;
    }

    prepareForFirstAccess () {
        super.prepareForFirstAccess();
        this.assistantToolKit().toolDefinitions().addToolsForInstance(this); // add any tools defined in the conversation
        // Returning to a conversation is a healing event: a turn that died
        // while we were away (reload mid-stream, exhausted retries) must not
        // leave the input wedged. Idempotent; guarded against live streams.
        this.runLoadHygiene();
        return this;
    }

    initPrototypeToolSlots () { // no super initPrototypeToolSlots() because we are not an assistable JSON group?
        assert(this.isPrototype(), "initPrototypeToolSlots() should only be called on a prototype");

        {
            const tool = this.methodNamed("pushHistory");
            tool.setDescription("Files the settled conversation buffer (everything since the last push) as one titled history episode. The filed messages leave your visible transcript once a newer episode supersedes them, replaced by a one-line record marker; the record itself stays queryable — expand it anytime with a one-off peekClientState peek {select: [{under: <its jsonId>, lod: \"full\"}], default: \"omit\"} — your standing view is untouched. Give records meaningful titles: they are your only index into the past.");
            tool.addParameter("title", "string", "Short episode title, named for what the episode was (e.g. the location just departed).");
            tool.addParameter("subtitle", "string", "OPTIONAL. One line on what happened — outcomes, open threads, notable changes.");
            tool.setReturnTypes(["null"]);
            tool.setIsToolable(true);
            tool.setIsSilentSuccess(true);
            tool.setIsSilentError(false);
            tool.setCallsOnCompletionTool(true);
        }
    }

    jsonHistoryString () {
        const lastMessage = this.messages().last();
        if (lastMessage) {
            const jsonHistory = lastMessage.jsonHistory();
            const s = JSON.stableStringifyWithStdOptions(jsonHistory, null, 2);
            return s;
        }
        return "[no messages]";
    }

    /**
   * @description Gets the service associated with the chat model.
   * @returns {Object} The service object.
   * @category Service
   */
    service () {
        return this.chatModel().service();
    }

    /**
   * @description Gets the chat model for the conversation.
   * @returns {SvAiChatModel} The chat model.
   * @category Configuration
   */
    chatModel () {
        if (this._chatModel) {
            return this._chatModel;
        }

        // Walk up the node ancestry looking for any node that provides a default model
        const ancestor = this.firstParentChainNodeThatRespondsTo("defaultChatModel");
        if (ancestor) {
            return ancestor.defaultChatModel();
        }

        // The object this conversation assists may name a default too. An
        // assistant held in a subnode-field slot has NO parent chain, so the
        // walk above never reached it — a campaign's defaultChatModel()
        // (GPT-6 Astra) was dead code and its assistant fell through to the
        // services default (Gemini) for every authored campaign (2026-09-14).
        const assisted = this.assistedObjectDefaultChatModel();
        if (assisted) {
            return assisted;
        }

        // Final fallback to the global services default
        const model = SvServices.shared().defaultChatModel();
        assert(model, "no default chat model");
        return model;
    }

    /**
     * @description The default model named by the assisted object, when it
     * declares one (defaultChatModel()); null otherwise.
     * @returns {SvAiChatModel|null}
     * @category Configuration
     */
    assistedObjectDefaultChatModel () {
        const assisted = this.assistedObject ? this.assistedObject() : null;
        if (assisted && typeof assisted.defaultChatModel === "function") {
            return assisted.defaultChatModel() || null;
        }
        return null;
    }

    /**
   * @description Gets the parent conversations object.
   * @returns {SvAiConversations|null} The parent conversations object or null.
   * @category Navigation
   */
    conversations () {
        const p = this.parentNode();
        if (p && p.thisClass().isKindOf(SvAiConversations)) {
            return p;
        }
        return null;
    }

    /**
   * @description Gets the maximum context token count.
   * @returns {Number} The maximum context token count.
   * @category Configuration
   */
    inputTokenLimit () {
        return this.chatModel().inputTokenLimit();
    }

    /**
   * @description Updates the token count for the conversation.
   * @returns {SvAiConversation} The current instance.
   * @category State
   */
    updateTokenCount () {
        // need to count the tokens in the chat history
        // and update the token count
        //const chatHistory = this.jsonHistoryString();
        // conact all the messages and the system prompt
        const allMessagesString = this.messages().map(m => m.content).join("\n");
        // estimate the token count
        const tokenCount = allMessagesString.length / 4;
        this.setTokenCount(tokenCount);
        return this;
    }

    /**
   * @description Checks and manages the token count.
   * @category State
   */
    checkTokenCount () {
        this.updateTokenCount();
        const tc = this.tokenCount();
        if (tc > this.inputTokenLimit() * 0.9) {
            this.compactTokens();
        }
    }

    /**
   * @description Compacts tokens to manage conversation length.
   * @category State
   */
    compactTokens () {
    }

    /**
   * @description Creates a new assistant message.
   * @returns {SvAiMessage} The new assistant message.
   * @category Message Creation
   */
    newAssistantMessage () {
        if (this.messagesRequiringCompletionBeforeUserResponse().length > 0) {
            this.messagesRequiringCompletionBeforeUserResponse();
            throw new Error("newAssistantMessage() should not be called if there are messages requiring completion before user response");
        }

        if (!this.hasIncompleteAiResponseMessages()) {
            this.hasIncompleteAiResponseMessages();
            throw new Error("newAssistantMessage() should not be called if there are incomplete ai response messages");
        }

        if (this.assistantToolKit() && !this.assistantToolKit().canSendResponsesNow()) {
            this.assistantToolKit().canSendResponsesNow();
            throw new Error("newAssistantMessage() should not be called if the assistant tool kit cannot send responses now");
        }

        const m = this.newMessage();
        m.setSpeakerName(this.aiSpeakerName());
        m.setRole("assistant");
        m.setConversation(this);
        return m;
    }

    /**
   * @description Creates a new system message.
   * @returns {SvAiMessage} The new system message.
   * @category Message Creation
   */
    newSystemMessage () {
        const m = this.newMessage();
        m.setSpeakerName("System Message");
        m.setRole("system");
        m.setIsComplete(true);
        m.setIsVisibleToUser(false);
        m.setConversation(this);
        return m;
    }

    /**
   * @description Creates a new user message.
   * @returns {SvAiMessage} The new user message.
   * @category Message Creation
   */
    newUserMessage () {
        const m = this.newMessage();
        m.setSpeakerName("User");
        m.setRole("user");
        m.setConversation(this);
        return m;
    }

    /**
   * @description Creates a new response message.
   * @returns {SvAiResponseMessage} The new response message.
   * @category Message Creation
   */
    newResponseMessage () {
        const m = this.newMessageOfClass(this.responseMsgClass());
        m.setConversation(this);
        this.addSubnode(m);
        return m;
    }

    /**
   * @description Gets the AI speaker name.
   * @returns {String} The AI speaker name.
   * @category Configuration
   */
    aiSpeakerName () {
        if (this._aiSpeakerName) {
            return this._aiSpeakerName;
        }
        return this.chatModel().title().toUpperCase();
    }

    /**
   * @description Handles chat input value.
   * @param {String} v - The chat input value.
   * @returns {SvAiResponseMessage} The response message.
   * @category Interaction
   */
    onChatInputValue (v) {
        const userMsg = this.newUserMessage();
        this.prepareUserInputMessage(userMsg, v);
        userMsg.setIsComplete(true); // this should trigger a requestResponse
        this.requestAnchorOnMessage(userMsg);
        SvSimpleSynth.clone().playSendBeep();
    }

    /**
   * @description Hook: populate a just-created user input message (content,
   * and optionally speaker attribution). Base sets the raw text; subclasses
   * may name the human speaker (e.g. the account's display name) or wrap
   * the content in app-specific markup. Chats that build their user
   * messages wholesale (e.g. a game session's party-seat naming) override
   * onChatInputValue instead and never reach this.
   * @param {SvAiMessage} userMsg
   * @param {String} v - the typed text
   * @category Chat Input
   */
    prepareUserInputMessage (userMsg, v) {
        userMsg.setContent(v);
    }

    /**
   * @description Composes the API specification prompt.
   * @returns {String} The API specification prompt.
   * @category Configuration
   */
    composeApiSpecPrompt () {
        let s = "The following APIs are available for you to use:\n\n";
        const apiCallClasses = this.apiCallClasses();
        const apiSpecPrompt = apiCallClasses.map(c => c.apiSpecPrompt()).join("\n\n");
        s += apiSpecPrompt;
        return s;
    }

    /**
   * @description Starts the conversation with a prompt.
   * @param {String} prompt - The initial prompt.
   * @returns {SvAiResponseMessage} The response message.
   * @category Interaction
   */
    startWithPrompt (prompt) {
        this.clear();
        //this.setSystemPrompt(prompt);
        const promptMsg = this.newSystemMessage();
        promptMsg.setContent(prompt);
        const responseMessage = promptMsg.requestResponse();
        return responseMessage;
    }

    clear () {
        this.assistantToolKit().removeAllToolCalls();
        this.setDeferredTurnRequestMessage(null); // a cleared conversation has no turn left to defer
        super.clear();
        return this;
    }

    /**
   * @description Handles a new message from an update.
   * @param {SvAiMessage} newMsg - The new message.
   * @category Message Handling
   */
    onNewMessageFromUpdate (/*newMsg*/) {
    }

    /**
   * @description Gets the AI visible history for a response.
   * @param {SvAiResponseMessage} aResponseMessage - The response message.
   * @returns {Array} The visible messages for AI.
   * @category Message Handling
   */
    aiVisibleHistoryForResponse (aResponseMessage) {
        assert(this.messages().includes(aResponseMessage));
        const previousMessages = this.messages().before(aResponseMessage);
        const visibleMessages = previousMessages.select(m => m.isVisibleToAi());
        return visibleMessages;
    }

    /**
   * @description The tag vocabulary whose spans are mechanical scaffolding a
   * human never reads (reasoning, tool traffic). Messages consult this via
   * SvConversationMessage.mechanicalTagNames. App conversations override and
   * concat their domain's tags.
   * @returns {Array<String>}
   * @category User Projection
   */
    mechanicalTagNames () {
        return ["tool-call", "tool-call-result", "request-info", "no-op"];
    }

    /**
   * @description The user-visible history — the mirror of
   * aiVisibleHistoryForResponse for the human audience: the messages a
   * person sees in the conversation. Used to compose the user-view
   * transcript handed to a simulated user (SvSimulatedUserController).
   * @returns {Array} The messages visible to the user.
   * @category User Projection
   */
    userVisibleHistory () {
        return this.messages().select(m => (m.isVisibleToUser ? m.isVisibleToUser() : true));
    }

    /**
   * @description The conversation as a human reads it: one speaker-labeled
   * line per user-visible message with substantive content (each message
   * projects itself via contentVisibleToUser — request tiles render their
   * prompt/options/answer, prose messages their stripped text). This is the
   * exact information set a simulated user is given — deliberately NOT the
   * AI-visible history, so a simulated user acting on hidden info is itself
   * a leak bug the projection surfaces.
   * @returns {String} The transcript.
   * @category User Projection
   */
    userVisibleTranscript () {
        // Episodic collapse — the SAME memory model composeJsonHistory
        // applies to the AI view, mirrored for the human reader: messages
        // filed to a superseded episode render as one summary line per block
        // (the block projects itself via transcriptSummaryLine); the newest
        // filed block and everything unfiled render in full. This is how a
        // person holds a long session too: recent scenes in detail, earlier
        // ones as a one-line recollection. It also bounds a simulated
        // user's per-turn context, which would otherwise grow for the life
        // of the session (filing copies messages to history and marks the
        // originals — they never leave messages()).
        const history = this.history ? this.history() : null;
        const newestBlock = (history && history.newestBlock) ? history.newestBlock() : null;
        const inlineBlockId = newestBlock ? newestBlock.jsonId() : null;
        const emittedBlockIds = new Set();
        const lines = [];
        this.userVisibleHistory().forEach(m => {
            const role = m.role ? m.role() : null;
            if (role === "system") {
                return; // shown in the UI (dev), but not part of the dialogue a user reads
            }
            const blockId = (m.filedToHistoryBlockId ? m.filedToHistoryBlockId() : null);
            if (blockId && blockId !== inlineBlockId) {
                if (!emittedBlockIds.has(blockId)) {
                    emittedBlockIds.add(blockId);
                    const block = history.blockWithJsonId(blockId);
                    if (block) {
                        lines.push(block.transcriptSummaryLine());
                    }
                }
                return; // superseded episode — collapsed into its summary line
            }
            const text = m.contentVisibleToUser ? m.contentVisibleToUser() : "";
            if (text.length === 0) {
                return; // mechanical-only — renders as nothing to the user
            }
            lines.push(m.transcriptSpeakerLabel() + ": " + text);
        });
        return lines.join("\n\n");
    }

    /**
   * @description True when nothing is in flight: no incomplete messages and
   * no uncompleted blocking tool calls. The settled/unsettled distinction a
   * simulated user (or any turn-taking automation) needs before acting.
   * @returns {Boolean}
   * @category User Projection
   */
    isSettled () {
        return this.incompleteMessages().length === 0
            && !this.assistantToolKit().hasUncompletedBlockingToolCalls();
    }

    /**
   * @description Given a settled conversation, is it the user's turn to
   * speak? Walks the user-visible history backwards: trailing mechanical
   * assistant messages (image tiles, tool scaffolding) are skipped; the
   * first substantive message decides — assistant prose means the user was
   * addressed and the conversation waits on them; anything else (a user
   * message, a settled request whose result is driving the AI's next turn)
   * means the AI owes the next move.
   * @returns {Boolean}
   * @category User Projection
   */
    awaitsUserProse () {
        const msgs = this.userVisibleHistory();
        for (let i = msgs.length - 1; i >= 0; i--) {
            const m = msgs[i];
            const role = m.role ? m.role() : null;
            if (role === "system") {
                return false; // nothing but the system prompt yet
            }
            const prose = m.contentVisibleToUser ? m.contentVisibleToUser() : "";
            if (role === "assistant") {
                if (prose.length === 0) {
                    continue; // trailing mechanical message — keep walking
                }
                return true;
            }
            return false; // the user (or a settled request) has the last word
        }
        return false;
    }

    /**
   * @description The request messages currently awaiting a user's answer
   * (blocking requests like dice rolls or choice prompts). Base conversations
   * have none; apps with request-message vocabularies override this so a
   * simulated user can find and answer them.
   * @returns {Array} The pending request messages.
   * @category User Projection
   */
    pendingUserRequests () {
        return [];
    }

    /**
   * @description The system prompt for a simulated user of this
   * conversation — who its human is and how they behave. This generic
   * default describes a curious tester; app conversations override to
   * provide their per-assistant persona (a player for a game master, a
   * builder for a builder assistant, …), typically loaded from a prompt
   * resource file.
   * @returns {String}
   * @category User Projection
   */
    simulatedUserPersonaPrompt () {
        return [
            "You are ROLE-PLAYING AS A HUMAN USER testing an AI-assisted application by using it.",
            "Below is the transcript of the conversation so far, exactly as the user sees it.",
            "",
            "Respond with ONLY your next turn as that user — one short, natural message,",
            "as if typing into the chat box. Do NOT respond as the assistant, do NOT",
            "describe the UI, do NOT explain that you are an AI or a test.",
            "Act with curiosity and a little variety: explore, ask questions, try things,",
            "occasionally take an unexpected but plausible action — the goal is to exercise",
            "the application, not to play it safe.",
            "When the assistant presents a list of OPTIONS to choose from, either reply with",
            "exactly one option's label to pick it, or answer in your own words if you'd",
            "rather do something else.",
            "",
            "Output your user turn as plain text with no tags and no preamble.",
        ].join("\n");
    }

    /**
   * @description Gets the chat request class.
   * @returns {Class} The chat request class.
   * @category Configuration
   */
    chatRequestClass () {
        return this.service().chatRequestClass();
    }

    /**
   * @description Handles message completion.
   * @param {SvAiMessage} aMsg - The completed message.
   * @returns {SvAiConversation} The current instance.
   * @category Message Handling
   */
    onMessageComplete (aMsg) {
        super.onMessageComplete(aMsg);
        this.assistantToolKit().onMessageComplete(aMsg);
        this.clearRecoveryIfResolved();
        return this;
    }

    /**
   * @description Called by a response message once, at the start of request
   * preparation (SvAiResponseMessage.newRequest), before the history is
   * composed and filtered. Subclasses reconcile derived request state here
   * so composition and estimation can render it without side effects.
   * Base: nothing.
   * @param {SvAiResponseMessage} responseMessage
   * @returns {SvAiConversation}
   * @category Message Handling
   */
    onWillComposeRequest (/*responseMessage*/) {
        return this;
    }

    /**
   * @description Retention for a tool result whose tool is no longer
   * registered (a retired tool name in an old transcript): { policy, note }
   * or null. Lets a rename keep old envelopes composing byte-for-byte under
   * the policy they were stored with. Base: none.
   * @param {String} toolName
   * @returns {Object|null}
   * @category Session State
   */
    retiredToolRetentionPolicy (/*toolName*/) {
        return null;
    }

    /**
   * @description Parks a turn request made while a response is still
   * streaming (see the deferredTurnRequestMessage slot). Latest trigger
   * wins: the AI reads full history, so one deferred turn covers them all.
   * @param {SvAiMessage} aMsg - the message whose requestResponse was deferred
   * @returns {SvAiConversation}
   * @category Turn Serialization
   */
    deferTurnRequestFrom (aMsg) {
        const prior = this.deferredTurnRequestMessage();
        console.warn(this.logPrefix(), "requestResponse while a response is streaming or a blocking tool call is open — deferring the turn for "
            + aMsg.svType() + (prior ? " (replacing a prior deferred trigger — one turn covers both)" : "") + " — waiting on " + this.turnWaitDescription());
        this.setDeferredTurnRequestMessage(aMsg);
        return this;
    }

    /**
   * @description What a deferred turn waits on: the responses still open and
   * the blocking tool calls, for the log.
   * @returns {String}
   * @category Turn Serialization
   */
    turnWaitDescription () {
        const responses = this.activeResponses().map(m => m.svTypeId() + (m.messageId ? " " + m.messageId() : ""));
        const tools = this.assistantToolKit().waitingOnDescription();
        return [responses.length ? "responses: " + responses.join(", ") : null, tools ? "tools: " + tools : null].filter(Boolean).join("; ") || "nothing (it fires at the next settle)";
    }

    /**
   * @description Fires a parked turn request once nothing is streaming and
   * no blocking tool work remains. Clears the slot before firing so a
   * re-defer can't loop.
   * @returns {SvAiConversation}
   * @category Turn Serialization
   */
    fireDeferredTurnRequestIfClear () {
        const msg = this.deferredTurnRequestMessage();
        if (!msg) {
            return this;
        }
        if (this.hasActiveResponses() || this.assistantToolKit().hasUncompletedBlockingToolCalls()) {
            return this; // a later gate-settle pass re-checks
        }
        this.setDeferredTurnRequestMessage(null);
        console.log(this.logPrefix(), "firing the deferred turn request from " + msg.svType());
        msg.requestResponse();
        return this;
    }

    /**
   * @description Send-gate settle hook (SvAssistantToolKit): when a
   * tool-results / runtime-events message just went out, ITS completion
   * drives the next turn — a parked trigger would duplicate it, so drop it.
   * Otherwise this is the safe moment to fire a deferred turn.
   * @param {Boolean} didSendMessage
   * @returns {SvAiConversation}
   * @category Turn Serialization
   */
    onToolCallGateSettled (didSendMessage) {
        super.onToolCallGateSettled(didSendMessage);
        if (didSendMessage) {
            if (this.deferredTurnRequestMessage()) {
                console.log(this.logPrefix(), "dropping the deferred turn trigger — the just-sent tool results message drives the next turn");
                this.setDeferredTurnRequestMessage(null);
            }
        } else {
            this.fireDeferredTurnRequestIfClear();
        }
        return this;
    }

    /**
   * @description Shuts down the conversation.
   * @returns {SvAiConversation} The current instance.
   * @category Lifecycle
   */
    shutdown () {
        this.messages().forEach(m => m.performIfResponding("shutdown"));
        return this;
    }

    messagesRequiringCompletionBeforeUserResponse () {
        return this.messages().select(m => m.requiresCompletionBeforeUserResponse());
    }

    /**
   * @description Gets incomplete messages.
   * @returns {Array} The incomplete messages.
   * @category Message Filtering
   */
    incompleteMessages () { // TODO: rename to incompleteMessagesRequiringCompletionBeforeUserResponse()
        // An errored message is TERMINAL — it will never reach completion, so it
        // must not gate user input. Without this, a failed AI response (network
        // error, 401, timeout, etc.) leaves the message permanently incomplete,
        // which keeps acceptsChatInput() false forever: the chat input stays
        // disabled (and Enter is cancelled, so it neither sends nor clears) until
        // a reload rebuilds the conversation without the in-flight errored message.
        return this.messagesRequiringCompletionBeforeUserResponse().select(m => !m.isComplete() && !m.hasError());
    }

    /**
   * @description Checks if there are incomplete messages.
   * @returns {Boolean} True if there are incomplete messages, false otherwise.
   * @category State
   */
    hasIncompleteMessages () {
        return this.incompleteMessages().length > 0;
    }

    incompleteAiResponseMessages () {
        return this.incompleteMessages().select(m => m.isKindOf(SvAiResponseMessage));
    }

    hasIncompleteAiResponseMessages () {
        return this.incompleteAiResponseMessages().length > 0;
    }

    /**
   * @description Gets active responses.
   * @returns {Array} The active responses.
   * @category Message Filtering
   */
    activeResponses () {
        return this.incompleteMessages().filter(m => m.isResponse());
    }

    /**
   * @description Checks if there are active responses.
   * @returns {Boolean} True if there are active responses, false otherwise.
   * @category State
   */
    hasActiveResponses () {
        return this.activeResponses().length > 0;
    }

    /**
   * @description Syncs the chat input state.
   * @returns {SvAiConversation} The current instance.
   * @category State
   */
    syncChatInputState () {
        return this;
    }

    /**
   * @description Checks if the conversation accepts chat input.
   * @returns {Boolean} True if it accepts chat input, false otherwise.
   * @category State
   */
    /**
   * @description Text-aware variant of acceptsChatInput: subclasses may allow
   * certain message KINDS through while the AI is busy (e.g. party chat that
   * never reaches the AI). Base ignores the text.
   * @param {String} text - The draft message text.
   * @returns {Boolean}
   * @category State
   */
    acceptsChatInputForText (/*text*/) {
        return this.acceptsChatInput();
    }

    acceptsChatInput () {
        // we block user input until all blocking tool calls are complete
        if (this.assistantToolKit().hasUncompletedBlockingToolCalls()) {
            return false;
        }

        // we block user input until all messages requiring completion before user response are complete
        if (this.incompleteMessages().length > 0) {
            return false;
        }
        return true;
    }

    /**
     * Diagnostic: a human-readable description of why chat input is currently
     * gated, or null when it is accepted. The view (chat input) asks for this
     * when a send is refused so we can see what we're waiting on instead of a
     * silent lock-up. Model-side fact — aggregates the assistant tool kit's
     * pending blocking calls and any messages still requiring completion; the
     * view does not compute the reason itself.
     * @returns {String|null}
     * @category State
     */
    chatInputBlockingReason () {
        if (this.acceptsChatInput()) {
            return null;
        }
        const reasons = [];
        const toolDesc = this.assistantToolKit().waitingOnDescription();
        if (toolDesc) {
            reasons.push("blocking tool call(s): " + toolDesc);
        }
        const incomplete = this.incompleteMessages();
        if (incomplete.length > 0) {
            const types = incomplete.map(m => (typeof m.svType === "function" ? m.svType() : "message"));
            reasons.push(incomplete.length + " incomplete message(s): " + types.join(", "));
        }
        if (reasons.length === 0) {
            // acceptsChatInput() is false but neither known gate explains it —
            // itself a useful signal (a subclass override or an unaccounted gate).
            return "input gated but no blocking tool calls or incomplete messages found (check acceptsChatInput overrides)";
        }
        return reasons.join("; ");
    }

    /* --- Client State --- */


    /**
   * @description Gets the session state tag map.
   * @returns {Map} The session state tag map.
   * @category Session State
   */
    clientStateTagMap () {
        const m = new Map();
        m.set("client-state",       "{Content removed as it has been outdated. See client-state tag in the last message of the conversation for the latest client state.}");
        m.set("client-state-patch", "{Content removed as the patch is already applied. See client-state tag in the last message of the conversation for the latest client state.}");
        return m;
    }

    /**
   * @description Gets the session JSON. This gets inserted into the last message of the conversation. Note: session JSON gets removed from all but the last message.
   * @returns {Object|null} The session JSON or null.
   * @category Session State
   */
    clientStateJson () {
        const delegate = this.assistedObject();
        if (delegate) {
            return delegate.serializeToJsonString(null, []);
        }
        return null;
    }

    /**
   * @description Gets the client state schema.
   * @returns {String} The client state schema.
   * @category Client State
   */
    clientStateJsonSchema () {
        const delegate = this.assistedObject();
        if (delegate) {
            return delegate.asRootJsonSchemaString();
        }
        return null;
    }

    // --- history filing (pushHistory tool) ---

    /**
   * @description Returns the history container, creating and installing one if
   * absent. Used at filing time so a conversation whose history slot never
   * materialized (e.g. loaded from a record/cloud-json predating the slot, or a
   * failed lazy load) can still file episodes instead of crashing. Read paths
   * tolerate a null history and must NOT call this — it would create empty
   * containers on read. Logs when it has to create one so the underlying cause
   * (a conversation that reached filing with no history) is captured.
   * @returns {SvAiConversationHistory}
   * @category History
   */
    historyOrCreate () {
        let history = this.history();
        if (!history) {
            console.warn(this.logPrefix(), "pushHistory: history was null at filing time — creating one (conversation likely loaded from a record predating the history slot)");
            history = SvAiConversationHistory.clone();
            this.setHistory(history);
        }
        return history;
    }

    /**
   * @description Tool: files the settled unfiled buffer as one titled history
   * episode. Copies (not moves) — the original message nodes stay in the
   * conversation untouched (the user's transcript keeps showing everything);
   * they just gain a filedToHistoryBlockId marker that the AI-visible
   * composition collapses to the block's handle marker once a newer block
   * supersedes it (see composeJsonHistory).
   * @param {SvToolCall} toolCall
   * @category History
   */
    pushHistory (toolCall) {
        try {
            const title = toolCall.parametersDict().title;
            const subtitle = toolCall.parametersDict().subtitle;
            if (!Type.isString(title) || title.trim().length === 0) {
                throw new Error("pushHistory: a non-empty title is required");
            }
            if (this.fileSettledMessagesAsEpisode(title, subtitle) === 0) {
                throw new Error("pushHistory: nothing to file — no settled messages since the last push");
            }
            toolCall.setCallResult(null);
        } catch (error) {
            toolCall.setCallError(error);
        }
    }

    /**
   * @description Files the settled unfiled buffer as one titled history
   * episode — the work of pushHistory, for a conversation (or an app) that
   * files on its own, as when the party moves to a new place. Settled means
   * complete: filing stops at the first message still being written (the
   * current response), so filed blocks stay contiguous.
   * @param {String} title
   * @param {String} [subtitle]
   * @returns {Number} how many messages were filed (0: nothing to file)
   * @category History
   */
    fileSettledMessagesAsEpisode (title, subtitle = "") {
        const candidates = this.settledUnfiledMessages();
        if (candidates.length === 0) {
            return 0;
        }
        const block = this.historyOrCreate().newBlockWithTitleAndSubtitle(title, subtitle);
        candidates.forEach(m => {
            block.addCopyOfMessage(m);
            m.setFiledToHistoryBlockId(block.jsonId());
        });
        console.log(this.logPrefix(), "filed " + candidates.length + " messages as '" + title + "' (" + block.jsonId() + ")");
        return candidates.length;
    }

    /**
   * @description Automatic filing (an app filing on its own, as on a scene
   * change): files the settled buffer unless a message holds the episode
   * open (holdsEpisodeOpen) — an activity still under way across the change.
   * @param {String} title
   * @param {String} [subtitle]
   * @returns {Number} how many messages were filed (0: nothing, or held open)
   * @category History
   */
    fileSettledMessagesAsEpisodeUnlessHeldOpen (title, subtitle = "") {
        if (this.isEpisodeHeldOpen()) {
            console.log(this.logPrefix(), "not filing '" + title + "': the episode is held open");
            return 0;
        }
        return this.fileSettledMessagesAsEpisode(title, subtitle);
    }

    /**
   * @description Whether a message holds the episode in progress open.
   * @returns {Boolean}
   * @category History
   */
    isEpisodeHeldOpen () {
        return this.messages().some(m => m.holdsEpisodeOpen && m.holdsEpisodeOpen());
    }

    /**
   * @description The messages a filing would take: those awaiting filing, up
   * to the first one still being written.
   * @returns {Array<SvAiMessage>}
   * @category History
   */
    settledUnfiledMessages () {
        const candidates = [];
        for (const m of this.messages()) {
            if (!this.isAwaitingFiling(m)) {
                continue;
            }
            if (!m.isComplete() && !m.hasError()) {
                break; // unsettled — stop here so filed blocks stay contiguous
            }
            candidates.push(m);
        }
        return candidates;
    }

    /**
   * @description Whether filing would take a message once it settles: part
   * of the AI's story, not filed yet, and not pinned in context. Pinned
   * messages (staysInContext) stay where they are, unchanged, so every
   * request's prefix up to them stays the same (prompt caching holds).
   * @param {SvAiMessage} m
   * @returns {Boolean}
   * @category History
   */
    isAwaitingFiling (m) {
        if (m.role() === "system") {
            return false; // the system prompt is not part of any episode
        }
        if (m.filedToHistoryBlockId && m.filedToHistoryBlockId()) {
            return false; // already filed in an earlier push
        }
        if (!m.isVisibleToAi || !m.isVisibleToAi()) {
            return false; // private/UI-only (e.g. party chat) — never copy into AI-queryable history
        }
        return !(m.staysInContext && m.staysInContext());
    }

    /**
   * @description Composes the AI-visible json history from message nodes,
   * collapsing filed episodes: messages filed to a superseded block emit
   * nothing individually — one handle-dict marker per block appears in their
   * place. The NEWEST filed block stays inline (one-episode lookback), so
   * {current buffer + previous episode} is always in full view. Markers are
   * regenerated from block state on every pass — nothing marker-shaped is
   * stored.
   *
   * options.collapseNewestBlock (default false): suspend the lookback and
   * collapse the newest filed block to its marker too — the context-pressure
   * escape valve (a fresh push normally reclaims no tokens because the new
   * block stays inline; near the context limit that luxury is suspended so
   * filing gives immediate relief).
   * @param {Array} messages - The visible message nodes, in order.
   * @param {Object} [options]
   * @returns {Array} Array of {role, content} dicts for the request.
   * @category History
   */
    composeJsonHistory (messages, options = {}) {
        const history = this.history();
        const newestBlock = (history && history.newestBlock) ? history.newestBlock() : null;
        const gapNotes = this.gapNotesForMessages(messages);
        const jsonFor = (m) => this.messagesJsonWithGapNote(m, gapNotes.get(m));
        if (!newestBlock) {
            return messages.map(jsonFor); // nothing filed yet
        }
        const inlineBlockId = options.collapseNewestBlock ? null : newestBlock.jsonId();
        const emittedBlockIds = new Set();
        const out = [];
        messages.forEach(m => {
            const blockId = (m.filedToHistoryBlockId ? m.filedToHistoryBlockId() : null);
            if (blockId && blockId !== inlineBlockId) {
                if (!emittedBlockIds.has(blockId)) {
                    emittedBlockIds.add(blockId);
                    const block = history.blockWithJsonId(blockId);
                    if (block) {
                        out.push(this.historyMarkerJsonForBlock(block));
                    }
                }
                return; // superseded episode — collapsed into its marker
            }
            out.push(jsonFor(m));
        });
        return out;
    }

    // --- gaps in time ---

    /**
   * @description How long the conversation must sit idle before the next
   * user message carries a note of the gap.
   * @returns {Number} ms
   * @category History
   */
    gapNoteThresholdMs () {
        return 6 * 60 * 60 * 1000;
    }

    /**
   * @description The user messages that follow a long idle gap, each with
   * its note ("[Resumed after 12 days]"), so the AI knows time has passed —
   * the player may have forgotten where things stood, and the state may have
   * changed outside the conversation. Derived from stored timestamps, so a
   * request composes the same way every time (prompt caching holds).
   * @param {Array} messages - The visible message nodes, in order.
   * @returns {Map} message -> note
   * @category History
   */
    gapNotesForMessages (messages) {
        const notes = new Map();
        let lastTime = null;
        messages.forEach(m => {
            const time = m.timestamp ? m.timestamp() : null;
            if (!Type.isNumber(time)) {
                return;
            }
            if (lastTime !== null && m.role() === "user" && time - lastTime >= this.gapNoteThresholdMs()) {
                notes.set(m, "[Resumed after " + this.descriptionOfGapMs(time - lastTime) + "]");
            }
            lastTime = time;
        });
        return notes;
    }

    descriptionOfGapMs (ms) {
        const hours = Math.round(ms / (60 * 60 * 1000));
        if (hours < 48) {
            return hours + " hours";
        }
        return Math.round(hours / 24) + " days";
    }

    /**
   * @description A message's request dict, its text led by a gap note when
   * it has one (text content only; other content goes as it is).
   * @param {SvConversationMessage} m
   * @param {String|undefined} note
   * @returns {Object}
   * @category History
   */
    messagesJsonWithGapNote (m, note) {
        const json = this.withLocalMessageId(m.messagesJson(), m.messageId());
        if (note && json && Type.isString(json.content)) {
            return Object.assign({}, json, { content: note + "\n" + json.content });
        }
        return json;
    }

    /**
     * @description Tags a composed dict with the id of what it stands for (a
     * message, or a filed episode's marker), so a block anchored after it can
     * find it again next request (SvAnchoredEphemeralBlock). A local field,
     * stripped before send (SvAiRequest.localMessageFieldNames).
     * @param {Object} json - a request message dict
     * @param {String|null} id
     * @returns {Object} the same dict
     * @category History
     */
    withLocalMessageId (json, id) {
        if (json && Type.isString(id)) {
            json.localMessageId = id;
        }
        return json;
    }

    /**
   * @description Count of settled messages awaiting filing (pinned ones are
   * not: they stay in context) — the unfiled backlog that filing reminders
   * key on.
   * @returns {Number}
   * @category History
   */
    unfiledSettledMessageCount () {
        return this.messages().filter(m => this.isAwaitingFiling(m) && (m.isComplete() || m.hasError())).length;
    }

    /**
   * @description Minimum unfiled backlog before historyFilingReminderIfNeeded
   * speaks up — below this, the live buffer is presumed to be one scene.
   * @returns {Number}
   * @category History
   */
    historyFilingReminderFloor () {
        return 6;
    }

    /**
   * @description An advisory filing reminder when the unfiled backlog
   * warrants one, else null. Designed for tool definitions'
   * resultReminderMethodName (see Function_ideal) — attach it to the result
   * of a tool call that marks an episode boundary (e.g. a view/state query
   * made on a scene change), so the reminder arrives at exactly the moment
   * the AI should file.
   * @returns {string|null}
   * @category History
   */
    historyFilingReminderIfNeeded () {
        const count = this.unfiledSettledMessageCount();
        if (count < this.historyFilingReminderFloor()) {
            return null;
        }
        return "REMINDER: " + count + " settled messages are not yet filed to history. If your latest actions closed out one or more episodes, file each completed episode now with pushHistory (title + subtitle). If nothing has concluded yet, continue normally.";
    }

    /**
   * @description The {role, content} dict marking a filed episode in the
   * AI-visible history: the block's lens handle (jsonId, title, subtitle,
   * count) wrapped in a history-record tag. Expanding it back is an ordinary
   * peekClientState expand-by-id on the jsonId.
   * @param {SvAiConversationHistoryBlock} block
   * @returns {Object}
   * @category History
   */
    historyMarkerJsonForBlock (block) {
        const roleName = this.service() ? this.service().serviceRoleNameForRole("user") : "user";
        const content = "<history-record>\n" + JSON.stableStringifyWithStdOptions(block.lensHandleJson(), null, 2) + "\n</history-record>";
        return this.withLocalMessageId({ role: roleName, content: content }, block.jsonId());
    }

    /**
   * @description Filters the JSON history of messages by each tool's declared
   * RESULT RETENTION POLICY (Function_ideal: setResultRetentionPolicy on the
   * tool method; read via the tool definition):
   *
   *   "keep" (default)   — results are never stripped (events: rolls, images).
   *   "keep-newest-only" — only the newest result survives, at ANY age.
   *                        NOTE: currently unused vocabulary (the view tools
   *                        moved to "outcome-only" — Plans/Cache-Safe Standing
   *                        View). Kept deliberately with its contract tested;
   *                        do not "simplify it away". Its flaw for cacheable
   *                        prompts: each new call rewrites the PREVIOUS newest
   *                        in place — a mid-history byte edit that busts the
   *                        provider prompt-cache prefix from that message on.
   *   "outcome-only"     — a result is a CALL OUTCOME, never a payload: a
   *                        small result (a bounded envelope, see
   *                        outcomeOnlyResultLimit) ships as stored, newest
   *                        and oldest alike; anything larger — a legacy tree
   *                        persisted before the policy existed — is stubbed
   *                        to the retention note from the first send. Either
   *                        way a given message's outbound bytes never change
   *                        between requests. The live payload rides a
   *                        never-stored request trailer instead (see
   *                        appendEphemeralUserContent). The .error and
   *                        .reminder fields are untouched, so call errors
   *                        ship frozen in place.
   *   "recent-responses:N" — a result survives until N ASSISTANT responses
   *                        follow it, then is stripped (recent errors matter,
   *                        old successes don't; keep N small so the rewritten
   *                        region stays confined to the tail for the prompt
   *                        cache). Counted in assistant messages, NOT raw
   *                        messages: a raw-message window shrank to under one
   *                        turn during chained tool sequences, stripping peek
   *                        results before the model ever read them (GM bug
   *                        report 2026-09-02). A result with no assistant
   *                        response after it is the current delivery and is
   *                        NEVER stripped.
   *
   * Stripping replaces json.result with the tool's setResultRetentionNote (or
   * a generic note); the CALL stays visible in the assistant text, so what
   * happened is never lost — only the payload.
   *
   * "keep-newest-only" and "recent-responses:N" age results out in BATCHES
   * (resultRetentionBatchSize): they judge only the settled part of the
   * history — up to the last whole batch of assistant responses — as if it
   * ended there, and leave everything after it as stored. A result is
   * stripped at a batch boundary, so the history is rewritten once per batch
   * instead of every few responses. Each rewrite costs the prompt cache from
   * the stripped message on, and a stripped result saves only its CACHED
   * price per later request, so stripping often cost more than it saved
   * (Gemini probes, 2026-11-01).
   *
   * Then the never-stored content goes in, in two kinds: the anchored block
   * (placeAnchoredEphemeralBlock — it stays where it was while its text is
   * unchanged), and the volatile tail (the callId note, and whatever
   * subclasses append after calling super), rebuilt every request and always
   * last. Composing has no side effects: jsonHistory() can run any number of
   * times (estimates, debug views) without changing the next request.
   * @param {Array} messages - The messages to filter.
   * @returns {Array} The filtered messages.
   * @category Session State
   */
    onFilterJsonHistory (messages) {
        const toolDefinitions = this.assistantToolKit() ? this.assistantToolKit().toolDefinitions() : null;
        if (toolDefinitions) {
            this.applyResultRetentionPolicies(messages, toolDefinitions); // only tool results age; everything below applies with or without tools
        }
        const block = this.placeAnchoredEphemeralBlock(messages);
        this.appendNextCallIdNote(messages);
        return this.appendAnchoredEphemeralReminder(messages, block);
    }

    /**
     * @description Strips aged tool-result payloads in place, by each tool's
     * result retention policy (the rules are in onFilterJsonHistory's doc).
     * Runs on the stored dicts only, before any ephemeral content is added.
     * @param {Array} messages - The stored message dicts.
     * @param {SvToolDefinitions} toolDefinitions
     * @returns {Array} The same array.
     * @category Session State
     */
    applyResultRetentionPolicies (messages, toolDefinitions) {
        let assistantRoleName = "assistant";
        try {
            if (this.service()) {
                assistantRoleName = this.service().serviceRoleNameForRole("assistant");
            }
        } catch (e) { // eslint-disable-line no-unused-vars
            // no chat model wired (headless fixture) — the generic name is right
        }
        const seenNewestOfTool = new Set();
        const responseCount = messages.filter((m, index) => index >= 1 && m.role === assistantRoleName).length;
        const openResponseCount = responseCount % this.resultRetentionBatchSize(); // responses after the last whole batch
        let assistantResponsesAfter = 0; // assistant messages strictly after the message being filtered
        for (let index = messages.length - 1; index >= 1; index--) { // skip index 0 (may be a system message)
            const m = messages[index];
            const isAssistant = m.role === assistantRoleName;
            const isOpen = assistantResponsesAfter + (isAssistant ? 1 : 0) <= openResponseCount; // after the last whole batch
            const settledResponsesAfter = assistantResponsesAfter - openResponseCount;
            m.content = m.content.mapContentOfTagsWithName("tool-call-result", (content) => {
                let resultJson;
                try {
                    resultJson = JSON.parse(content);
                } catch (parseError) { // eslint-disable-line no-unused-vars
                    return content; // not a JSON result payload — leave it alone
                }
                const toolName = resultJson ? resultJson.toolName : null;
                if (!toolName) {
                    return content;
                }
                const toolDef = toolDefinitions.toolDefinitionWithName(toolName);
                const retired = toolDef ? null : this.retiredToolRetentionPolicy(toolName);
                const policy = (toolDef && toolDef.resultRetentionPolicy) ? toolDef.resultRetentionPolicy() : (retired ? retired.policy : "keep");
                if (!policy || policy === "keep") {
                    return content;
                }
                if (policy === "outcome-only") {
                    if (this.isOutcomeEnvelope(resultJson.result)) {
                        return content; // the model sees WHAT the call did; bytes are already stable
                    }
                    // A payload masquerading as an outcome (legacy stored
                    // tree): stub it from the FIRST send, newest included, so
                    // this tag's outbound bytes never change between requests.
                    // The .error/.reminder fields below survive: only .result
                    // is replaced.
                } else if (isOpen) {
                    return content; // after the last whole batch: aged out at the next boundary
                } else if (policy === "keep-newest-only") {
                    if (!seenNewestOfTool.has(toolName)) {
                        seenNewestOfTool.add(toolName); // newest survives, whatever its age
                        return content;
                    }
                } else if (policy.startsWith("recent-responses:")) {
                    const windowSize = parseInt(policy.split(":")[1], 10);
                    if (!(windowSize > 0)) {
                        console.warn(this.logPrefix(), "invalid recent-responses retention policy '" + policy + "' on tool '" + toolName + "' — keeping result");
                        return content;
                    }
                    if (settledResponsesAfter < windowSize) {
                        return content; // the model hasn't had N responses to act on it yet
                    }
                } else {
                    console.warn(this.logPrefix(), "unknown result retention policy '" + policy + "' on tool '" + toolName + "' — keeping result");
                    return content;
                }
                const note = (toolDef && toolDef.resultRetentionNote && toolDef.resultRetentionNote())
                    || (retired && retired.note)
                    || "result removed to save tokens (results of this tool are retained only briefly; call it again if needed)";
                resultJson.result = note;
                return JSON.stableStringifyWithStdOptions(resultJson, null, 2);
            });
            if (isAssistant) {
                assistantResponsesAfter++;
            }
        }
        return messages;
    }

    // --- anchored ephemeral block ---

    /**
     * @description The text of a never-stored block this conversation shows
     * the AI on every request and wants kept in place while it is unchanged
     * (an app's rendering of current state, say), or null for none. Called
     * once per composed request. Base: none.
     * @returns {String|null}
     * @category Request Composition
     */
    anchoredEphemeralText () {
        return null;
    }

    /**
     * @description A short fixed line for the tail when the anchored block
     * sits earlier in the history, not at its end — telling the AI the block
     * above still holds — or null for none. Base: none.
     * @returns {String|null}
     * @category Request Composition
     */
    anchoredEphemeralReminderText () {
        return null;
    }

    /**
     * @description Puts the anchored block (anchoredEphemeralText) into the
     * request's stored message dicts. While its text is unchanged, the
     * message it follows is still in the request and the request goes to the
     * model that accepted it there, it goes back where it was, so the request
     * starts with the previous one's bytes through the block and a provider's
     * prefix cache covers history and block alike. Otherwise it is placed
     * fresh after the newest stored message. Exactly one, always current;
     * with no text, nothing is placed. Changes nothing on the conversation:
     * the block is committed only when a provider accepts the request
     * (commitAnchoredEphemeralBlock).
     * @param {Array} messages - The stored message dicts.
     * @returns {SvAnchoredEphemeralBlock|null} The block placed, if any.
     * @category Request Composition
     */
    placeAnchoredEphemeralBlock (messages) {
        const text = this.anchoredEphemeralText();
        if (!text) {
            return null;
        }
        const block = this.anchoredEphemeralBlockFor(text, messages);
        this.insertAnchoredEphemeralBlock(messages, block);
        return block;
    }

    /**
     * @description The accepted block when it can stay in place for this
     * text and model; otherwise a new one after the newest stored message.
     * @param {String} text
     * @param {Array} messages - The stored message dicts.
     * @returns {SvAnchoredEphemeralBlock}
     * @category Request Composition
     */
    anchoredEphemeralBlockFor (text, messages) {
        const accepted = this.anchoredEphemeralBlock();
        if (accepted && accepted.isValidFor(text, messages) && accepted.isCarriedBy(this.chatModel())) {
            return accepted;
        }
        return SvAnchoredEphemeralBlock.withTextAfterNewestStoredIn(text, messages);
    }

    /**
     * @description Inserts the block's dict where it belongs, through the
     * service (spacers on alternating-role providers); the generic shape when
     * no service is resolvable (headless fixtures).
     * @param {Array} messages
     * @param {SvAnchoredEphemeralBlock} block
     * @returns {Array} The same array.
     * @category Request Composition
     */
    insertAnchoredEphemeralBlock (messages, block) {
        const index = block.insertionIndexIn(messages);
        const isSettled = block.isCarriedBy(this.chatModel());
        const service = this.ephemeralContentService();
        if (service) {
            return service.insertAnchoredEphemeralDict(messages, index, block.messageDict(service.userRoleName(), isSettled));
        }
        messages.splice(index, 0, block.messageDict("user", isSettled));
        return messages;
    }

    /**
     * @description A request carrying this block (rebuilt from its body,
     * SvAnchoredEphemeralBlock.inMessageDicts) is being sent. Hook, for
     * logging; block.isSettledInRequest() says whether it stayed where an
     * accepted request had it. Base: nothing.
     * @param {SvAnchoredEphemeralBlock} block
     * @category Request Composition
     */
    willSendAnchoredEphemeralBlock (/*block*/) {
    }

    /**
     * @description A provider accepted a request carrying this block, sent to
     * this model: its bytes, where they sit, are now in that provider's
     * prefix cache, so later requests to the same model keep it there while
     * its text is unchanged. The only place the conversation's block changes.
     * @param {SvAnchoredEphemeralBlock} block
     * @param {SvAiChatModel} chatModel - the model the request went to
     * @returns {SvAiConversation}
     * @category Request Composition
     */
    commitAnchoredEphemeralBlock (block, chatModel) {
        this.setAnchoredEphemeralBlock(block.setCarrierChatModel(chatModel));
        return this;
    }

    /**
     * @description Adds anchoredEphemeralReminderText to the tail when the
     * block sits inside the history rather than at its end.
     * @param {Array} messages - The request message dicts.
     * @param {SvAnchoredEphemeralBlock|null} block - the block this request placed
     * @returns {Array} The same array.
     * @category Request Composition
     */
    appendAnchoredEphemeralReminder (messages, block) {
        const text = this.anchoredEphemeralReminderText();
        if (!block || !text || !block.isFollowedByStoredMessagesIn(messages)) {
            return messages;
        }
        return this.appendEphemeralUserContent(messages, text);
    }

    /**
     * @description How many assistant responses make one batch of result
     * aging (see onFilterJsonHistory): a result past its retention window is
     * stripped when a batch completes, not on the next response.
     * @returns {Number}
     * @category Session State
     */
    resultRetentionBatchSize () {
        return 10;
    }

    /**
     * @description Tells the AI its next free callId, on the never-stored
     * trailer of each request. It numbers its calls itself (call_0, call_1, …)
     * from what it can see, and filing a reply into history hides the ids of
     * that reply's calls that sent no result (a silent success, an image
     * still generating): it then reuses one, and that call fails as a
     * collision (seen on dev: call_28 after a filed generateImage call_28,
     * 2026-10-30). Nothing is added before the first call.
     * @param {Array} messages - The request message dicts (post-filter).
     * @returns {Array} The same array.
     * @category Tool Calls
     */
    appendNextCallIdNote (messages) {
        const next = this.nextCallIdNumber();
        return next > 0 ? this.appendEphemeralUserContent(messages, "Next free callId: call_" + next + " (number new tool calls from it).") : messages;
    }

    /**
     * @description One more than the highest call_N in any message of the
     * conversation, filed or not — calls and results alike; 0 when none. The
     * system prompt is left out: its examples use ids of their own.
     * @returns {Number}
     * @category Tool Calls
     */
    nextCallIdNumber () {
        let highest = -1;
        this.messages().forEach((m) => {
            const isSystem = m.role && m.role() === "system";
            const content = (!isSystem && m.content) ? m.content() : null;
            if (typeof content === "string" && content.includes("call_")) {
                for (const match of content.matchAll(/"callId"\s*:\s*"call_(\d+)"/g)) {
                    highest = Math.max(highest, Number(match[1]));
                }
            }
        });
        return highest + 1;
    }

    /**
     * @description The largest serialized .result an "outcome-only" tool may
     * ship in place. Outcomes are a few hundred bytes ({ adopted, note });
     * the payloads the policy exists to keep out of history are kilobytes.
     * @returns {Number}
     * @category Session State
     */
    outcomeOnlyResultLimit () {
        return 1024;
    }

    /**
     * @description Whether a stored tool result is small enough to be an
     * outcome envelope rather than a payload.
     * @param {*} result
     * @returns {Boolean}
     * @category Session State
     */
    isOutcomeEnvelope (result) {
        const serialized = JSON.stringify(result === undefined ? null : result);
        return serialized.length <= this.outcomeOnlyResultLimit();
    }

    /**
   * @description Appends never-stored per-request content (a standing-view
   * trailer, a filing reminder) to the outbound message-dict array via the
   * service's ephemeral-append path (spacer handling, isEphemeral marking —
   * see SvAiService.appendEphemeralUserContent and Plans/Cache-Safe Standing
   * View). Falls back to a plain marked user dict when no service is
   * resolvable (headless fixtures). Never touches stored message nodes.
   * @param {Array} messages - The request message dicts (post-filter).
   * @param {String} text - The content to append.
   * @returns {Array} The same array.
   * @category Session State
   */
    appendEphemeralUserContent (messages, text) {
        const service = this.ephemeralContentService();
        if (service) {
            return service.appendEphemeralUserContent(messages, text);
        }
        const last = messages.length ? messages[messages.length - 1] : null;
        if (last && last.isEphemeral === true && last.role === "user" && last.isAnchoredEphemeral !== true) {
            last.content = last.content + "\n\n" + text;
            return messages;
        }
        messages.push({ role: "user", content: text, isEphemeral: true });
        return messages;
    }

    /**
     * @description The service that shapes ephemeral request content for its
     * provider (spacers, merging), or null when none is resolvable (a
     * headless fixture with no chat model wired).
     * @returns {SvAiService|null}
     * @category Request Composition
     */
    ephemeralContentService () {
        let service = null;
        try {
            service = this.service();
        } catch (e) { // eslint-disable-line no-unused-vars
            // no chat model wired (headless fixture) — use the generic shape
        }
        return (service && typeof service.appendEphemeralUserContent === "function") ? service : null;
    }

    /*
  const schemaString = JSON.stableStringifyWithStdOptions(schema, null, 2);
  const jsonString = JSON.stableStringifyWithStdOptions(json, null, 2);
*/

    // --- tool calls ---

    onStream_toolCall_TagText (innerTagString, aMessage) { // sent by SvAiParsedResponseMessage
        assert(aMessage);
        this.assistantToolKit().handleToolCallTagFromMessage(innerTagString, aMessage);
    }

    /**
     * @description Handles a tool-call tag found inside an ignored block (e.g.
     * <scene-description>) — sent by SvAiParsedResponseMessage at message completion. The
     * call is never executed; it either settles as an error the AI can react
     * to, or attaches a warning to the registered duplicate. See
     * SvToolCalls.handleOrphanedToolCallTagFromMessage.
     * @param {string} innerTagString - The tool call JSON string.
     * @param {SvAiResponseMessage} aMessage - The message the tag was found in.
     * @param {string} contextTagName - The ignored ancestor tag name (e.g. "scene-description").
     * @category Tool Calls
     */
    onOrphanedToolCallTag (innerTagString, aMessage, contextTagName) {
        assert(aMessage);
        // Mirror/client conversations never drive tool calls locally
        if (typeof this.shouldProcessToolCalls === "function" && !this.shouldProcessToolCalls()) {
            return;
        }
        this.assistantToolKit().handleOrphanedToolCallTagFromMessage(innerTagString, aMessage, contextTagName);
    }

    assertNoUncompletedBlockingToolCalls () {
        const tk = this.assistantToolKit();
        if (tk) {
            if (tk.hasUncompletedBlockingToolCalls()) {
                let blockingCalls = tk.blockingCalls();
                const blockingCallsString = blockingCalls.map(c => c.toolDefinition().name()).join(", ");
                console.error("**ERROR**:", this.logPrefix(), "assertNoUncompletedBlockingToolCalls() called when there are uncompleted blocking tool calls: " + blockingCallsString);
                tk.hasUncompletedBlockingToolCalls();
            }
        }

    }

    addSubnode (subnode) {
        if (subnode.isKindOf(SvAiResponseMessage)) {
            this.assertNoUncompletedBlockingToolCalls();
        }
        super.addSubnode(subnode);
    }

}.initThisClass());
