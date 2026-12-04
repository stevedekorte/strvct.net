/**
 * @module library.services.AiServiceKit
 */

/**
 * @class SvAiMessage
 * @extends SvConversationMessage
 * @classdesc Represents an AI message in a conversation. This class handles different roles
 * (system, user, assistant) and manages the content and behavior of the message.
 */
"use strict";

(class SvAiMessage extends SvConversationMessage {

    /**
   * @description Returns an array of valid roles for the AI message.
   * @returns {string[]} Array of valid roles.
   * @category Configuration
   */
    validRoles () {
    /*
      system: high-level instructions to guide the model's behavior throughout the conversation.
      user: role represents the user or the person initiating the conversation. You provide user messages or prompts in this role to instruct the model.
      assistant: role represents the AI model or the assistant.
      The model generates responses in this role based on the user's prompts and the conversation history.
    */

        return [
            "system",
            "user",
            "assistant"
        ];
    }

    /**
   * @description Initializes the prototype slots for the SvAiMessage class.
   * @category Initialization
   */
    initPrototypeSlots () {

        /**
     * @member {string} role - The role of the message (user, system, or assistant).
     * @category Message Properties
     */
        {
            const slot = this.newSlot("role", "user");
            slot.setShouldJsonArchive(true);
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setValidValues(this.validRoles());
            slot.setCanInspect(true);
            slot.setInspectorPath(this.svType());
            slot.setIsInJsonSchema(true);
        }

        /**
     * @member {boolean} isVisibleToAi - Determines if the message is visible to the AI.
     * @category Message Properties
     */
        {
            const slot = this.newSlot("isVisibleToAi", true);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(true);
            slot.setCanInspect(true);
            slot.setInspectorPath(this.svType());
            slot.setIsInJsonSchema(true);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {String} filedToHistoryBlockId - jsonId of the SvAiConversationHistoryBlock
     * this message was filed into by pushHistory, or null if unfiled. A projection
     * marker only: the message stays in the conversation (and the user's transcript);
     * the AI-visible composition collapses filed messages to the block's marker once
     * a newer block supersedes it. NOT in the json schema — message slots in the
     * schema leak into tool-call schemas (see the isTyping/rollRequest bug).
     * @category History
     */
        {
            const slot = this.newSlot("filedToHistoryBlockId", null);
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(true);
            slot.setCanInspect(true);
            slot.setInspectorPath(this.svType());
            slot.setIsInJsonSchema(false);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Boolean} staysInContext - Pinned: filing passes this message
     * by, so it stays in the AI-visible history, in place and byte-for-byte,
     * while the messages around it are filed (an instruction the AI needs for
     * as long as an activity lasts, such as a skill). Unpinned, the next
     * filing takes it as usual. Not in the json schema (see filedToHistoryBlockId).
     * @category History
     */
        {
            const slot = this.newSlot("staysInContext", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(true);
            slot.setCanInspect(true);
            slot.setInspectorPath(this.svType());
            slot.setIsInJsonSchema(false);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Boolean} holdsEpisodeOpen - While set, the episode in progress
     * is not filed automatically (fileSettledMessagesAsEpisodeUnlessHeldOpen):
     * an activity that runs across scene changes — a chase, a fight that moves
     * — stays one episode. A filing the AI asks for (pushHistory) still files.
     * @category History
     */
        {
            const slot = this.newSlot("holdsEpisodeOpen", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(true);
            slot.setCanInspect(true);
            slot.setInspectorPath(this.svType());
            slot.setIsInJsonSchema(false);
            slot.setIsInCloudJson(true);
        }

        /**
     * @member {Action} requestResponseAction - Action for requesting a response.
     * @category Actions
     */
        {
            const slot = this.newSlot("requestResponseAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Request Response");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setCanInspect(true);
            slot.setActionMethodName("requestResponse");
        }

    }

    initPrototype () {
        this.setShouldStore(true);
        this.setCanDelete(false);
    }

    /**
   * @description Initializes the SvAiMessage instance.
   * @category Initialization
   */
    init () {
        super.init();
        this.setContent("");
    }

    /**
   * @description Checks if the message is a response.
   * @returns {boolean} Always returns false for SvAiMessage.
   * @category Message Properties
   */
    isResponse () {
        return false;
    }

    didUpdateSlotRole (oldValue, newValue) {
        if (this.hasDoneInit()) {
            console.log(this.logPrefix(), "didUpdateSlotRole", oldValue, newValue);
            if (newValue === "assistant") {
            }
        }
    }

    /**
   * @description Determines if the message is visible.
   * @returns {boolean} True if the role is not "system", false otherwise.
   * @category Message Properties
   */
    isVisible () {
        // NOTE: this is the real place to hide the tool call results from non-dev users
        const devMode = SvApp.shared().developerMode();

        if (devMode) {
            return true; // reveal never-shown messages (tool results, system)
        }

        // A message marked not for the user stays out of the chat: tool
        // results, runtime-event reports ("Runtime Events"), the "Continue."
        // nudges. This used to test for the speaker name "Tool Call Results"
        // alone, so a runtime-event report showed as raw JSON in every
        // assistant chat that received one (2026-12-04).
        if (!this.isVisibleToUser() || this.speakerName() === "Tool Call Results") {
            return false;
        }

        // compose with the base: SvConversationMessage folds in display-lifetime
        // expiry (Plans/Disappearing Messages) and the isVisible slot
        return this.role() !== "system" && super.isVisible();
    }

    /**
   * @description Checks if the value is editable.
   * @returns {boolean} True if the role is "user", false otherwise.
   * @category Message Properties
   */
    valueIsEditable () {
        return this.role() === "user";
    }

    /**
   * @description Returns the AI speaker name.
   * @returns {string} The name of the AI speaker.
   * @category Message Properties
   */
    aiSpeakerName () {
        return "LLM";
    }

    /**
   * @description Gets the content of the message.
   * @returns {string} The content of the message.
   * @category Message Properties
   */
    content () {
        return this.value();
    }

    /**
   * @description Sets the content of the message.
   * @param {string} s - The content to set.
   * @returns {SvAiMessage} This instance for chaining.
   * @category Message Properties
   */
    setContent (s) {
        this.setValue(s);
        this.directDidUpdateNode();
        return this;
    }

    /**
   * @description Generates a subtitle for the message.
   * @returns {string} The generated subtitle.
   * @category Message Properties
   */
    subtitle () {
        let s = this.content();
        if (Type.isNullOrUndefined(s)) {
            s = "";
        }

        const max = 40;
        if (s.length > max) {
            s = this.content().slice(0, max) + "...";
        }
        return this.role() + "\n" + s;
    }

    /**
   * @description Calculates an approximate token count for the message content.
   * @returns {number} The estimated token count.
   * @category Message Properties
   */
    tokenCount () {
        const s = this.content();
        if (Type.isNullOrUndefined(s)) {
            return 0;
        }
        return Math.ceil(s.length / 4); // approximation
    }

    /**
   * @description Gets the service associated with the conversation.
   * @returns {Object} The service object.
   * @category Service
   */
    service () {
        return this.conversation().service();
    }

    /**
   * @description Generates a JSON representation of the message for the service.
   * @returns {Object} JSON object with role and content.
   * @category JSON
   */
    messagesJson () {
        const dict = {
            role: this.service().serviceRoleNameForRole(this.role()),
            content: this.contentVisisbleToAi()
        };
        return this.thisClass().markStablePrefix(dict);
    }

    /**
     * @description The token a prompt places where its stable part ends —
     * text before it is the same for every conversation of its kind, text
     * after it varies (by world, by settings). It never reaches a provider:
     * markStablePrefix() removes it and records where it stood.
     * @returns {string}
     * @category JSON
     */
    static stablePrefixBoundary () {
        return "<stable-prefix-end/>";
    }

    /**
     * @description Removes the stable-prefix boundary from a message dict's
     * content and records its position as `stablePrefixLength` — ours, like
     * `isEphemeral`, and stripped on the common send path
     * (SvAiRequest.stripLocalMessageFields). A provider with explicit cache
     * breakpoints (Anthropic) caches the stable part on its own, so
     * conversations that differ only after it share that cache; every other
     * provider just sends the joined text.
     * @param {Object} dict - {role, content}
     * @returns {Object} the same dict
     * @category JSON
     */
    static markStablePrefix (dict) {
        const boundary = this.stablePrefixBoundary();
        const content = dict.content;
        const at = (typeof content === "string") ? content.indexOf(boundary) : -1;
        if (at !== -1) {
            dict.content = content.slice(0, at) + content.slice(at + boundary.length);
            dict.stablePrefixLength = at;
        }
        return dict;
    }

    /**
   * @description Gets the content visible to the AI.
   * @returns {string} The content visible to the AI.
   * @category Message Properties
   */
    contentVisisbleToAi () {
        return this.content();
    }

    /**
   * @description Checks if a response can be requested.
   * @returns {boolean} True if a response can be requested, false otherwise.
   * @category Actions
   */
    canRequestResponse () {
        return this.isVisibleToAi();
    }

    /**
   * @description Provides information for the request response action.
   * @returns {Object} Action information object.
   * @category Actions
   */
    requestResponseActionInfo () {
        return {
            isEnabled: this.canRequestResponse(),
            //title: "",
            isVisible: this.canRequestResponse()
        };
    }

    /**
   * @description Placeholder method for sending a message.
   * @throws {Error} Always throws an error indicating to use requestResponse instead.
   * @category Actions
   */
    send () {
        throw new Error("use requestResponse instead");
    }

    /**
   * @description Gets the response message class for the conversation.
   * @returns {Class} The response message class.
   * @category Message Properties
   */
    responseMsgClass () {
        return this.conversation().responseMsgClass();
    }


    /**
   * @description Requests a response from the AI.
   * @returns {Object} The response message object.
   * @category Actions
   */
    requestResponse () {
        if (!this.canRequestResponse()) {
            // e.g. party chat (isVisibleToAi false): logged and shared with
            // other participants, but never drives the AI loop.
            return null;
        }
        // Parallel-turn guard: turn triggers are independent (a completed
        // user message, a tool-results message, a runtime-event wake) and can
        // land while a response is still streaming. Starting a second request
        // then runs two turns from the same history point (observed: the
        // adventure opening narrated twice in parallel). Park the request on
        // the conversation instead; it fires when the send gate settles.
        // The same guard covers a turn requested while a BLOCKING tool call is
        // still open (a presentChoices addressed to one player, a roll awaiting
        // its dice): starting a request then runs a turn the tool result will
        // run again, and the two responses race each other's tool calls (a
        // second player's chat during another's choice wedged the table,
        // 2026-09-22). Parked the same way: the tool-results message that
        // closes the call carries this message in history and drives the turn.
        if (this.conversation().hasActiveResponses() || this.conversation().assistantToolKit().hasUncompletedBlockingToolCalls()) {
            this.conversation().deferTurnRequestFrom(this);
            return null;
        }
        this.conversation().assertNoUncompletedBlockingToolCalls();
        // queued nextTurn runtime event reports ride a user turn: they go out
        // as an invisible message after this one, which requests the reply
        if (this.isUserMessage() && this.conversation().assistantToolKit().sendRuntimeEventReportsWithUserTurn()) {
            return null;
        }


        const response = this.conversation().newMessageOfClass(this.responseMsgClass());
        this.conversation().addSubnode(response);
        response.setSpeakerName(this.conversation().aiSpeakerName());

        try {
            // asyncMakeRequest returns a Promise — the surrounding
            // try/catch only catches synchronous throws (e.g. from
            // setting up the request). If the promise rejects, the
            // error is silent: the empty `response` message we just
            // appended sits in the chat forever, no stream ever fires
            // (no `onStreamStart` → activityState never moves off
            // "idle"), and the user has no signal anything went
            // wrong. Hook the rejection to record the error on the
            // response message itself.
            const reqPromise = response.asyncMakeRequest();
            if (reqPromise && typeof reqPromise.catch === "function") {
                reqPromise.catch((err) => {
                    console.warn("[SvAiMessage.requestResponse] asyncMakeRequest rejected:", err && err.message ? err.message : err);
                    try {
                        if (typeof response.setError === "function") response.setError(err);
                        if (typeof response.setIsComplete === "function" && !response.isComplete()) {
                            response.setIsComplete(true);
                        }
                    } catch (secondaryFailure) { /* swallow secondary failures */ } // eslint-disable-line no-unused-vars
                });
            }
        } catch (error) {
            if (error instanceof SvAiRequestOverloadedError) {
                // Overload/outage handling lives on the response message now:
                // SvAiRequest.onError() runs the retry ladder, and
                // SvAiResponseMessage.onRequestError() tries the failover model
                // (asyncTryFailoverModel) before parking the turn. Nothing to do
                // here — a synchronous throw from request SETUP is not an
                // outage, so it propagates like any other setup failure.
                error.rethrow();
            } else {
                error.rethrow();
            }
        }
        return response;
    }

    /**
   * @description Gets the error message if there's an error in the value.
   * @returns {string|null} The error message or null if no error.
   * @category Error Handling
   */
    valueError () {
        const e = this.error();
        return e ? e.message : null;
    }

    /**
   * @description Handles input value changes.
   * @category Event Handling
   */
    onValueInput () {
        this.requestResponse();
    }

    /**
   * @description Cleans up the message if it's incomplete.
   * @category Cleanup
   */
    cleanupIfIncomplete () {
        super.cleanupIfIncomplete();
        if (!this.isComplete()) {
            if (this.role() === "user") {
                this.cleanupUserMessage();
            } else {
                this.cleanupAssistantMessage();
            }
        }
    }

    /**
   * @description Cleans up an incomplete assistant message.
   * @category Cleanup
   */
    cleanupAssistantMessage () {
        if (this.svType() === "SvAiResponseMessage") {
            if (this.requiresCompletionBeforeUserResponse()) {
                // TODO: add sanity check before deleting
                this.deleteFollowingMessages();
                this.setContent("");
                this.asyncMakeRequest();
            }
        }
    }

    /**
   * @description Cleans up an incomplete user message.
   * @category Cleanup
   */
    cleanupUserMessage () {

        // TODO: add sanity check before deleting
        this.deleteFollowingMessages();
        this.requestResponse();
    }

}.initThisClass());
