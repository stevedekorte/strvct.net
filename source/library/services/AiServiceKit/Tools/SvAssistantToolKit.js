"use strict";

/**
* @module library.services.AiServiceKit.Tools
* @class SvAssistantToolKit
* @extends SvSummaryNode
* @classdesc Manages the tool definitions and calls for an SvAiConversation.
* Notes:
* - toolCalls is the queue of tool calls to be made.
* - each call has a link to it's toolResult
*/

(class SvAssistantToolKit extends SvSummaryNode {
    /*
   * Initializes the prototype slots.
   * @category Initialization
   */
    initPrototypeSlots () {

        {
            const slot = this.newSlot("conversation", null); // a reference to the conversation which owns this object
            slot.setSlotType("SvConversation");
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(false);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("toolDefinitions", null);
            slot.setFinalInitProto(SvToolDefinitions);
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(false);
        }

        {
            const slot = this.newSlot("toolCalls", null);
            slot.setFinalInitProto(SvToolCalls);
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("failedToolCalls", null);
            slot.setFinalInitProto(SvToolCalls);
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("successfulToolCalls", null);
            slot.setFinalInitProto(SvToolCalls);
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        {
            const slot = this.newSlot("runtimeEventReports", null);
            slot.setFinalInitProto(SvRuntimeEventReports);
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            // runtime-event loop guard: a report's coalesceKey, counted per
            // drain that included it. Session-local, not stored.
            const slot = this.newSlot("runtimeEventGuard", null);
            slot.setSlotType("SvRepeatGuard");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setIsSubnodeField(false);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
        }

        {
            // tool-error loop guard: "toolName: error", counted per results
            // send that carried that failure. Session-local, not stored.
            const slot = this.newSlot("toolErrorGuard", null);
            slot.setSlotType("SvRepeatGuard");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setIsSubnodeField(false);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
        }
    }

    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
        this.setSummaryFormat("{value}");
        this.setHasNewlineAfterSummary(true);
        this.setNodeCanReorderSubnodes(false);
        this.setCanDelete(false);

        /*
        this.setSummaryFormat("{value}");
        this.setHasNewlineAfterSummary(true);
        */
    }

    finalInit () {
        super.finalInit();
        this.setTitle("SvAssistantToolKit");
        this.toolCalls().setAssistantToolKit(this);
        this.failedToolCalls().setTitle("Failed Tool Call Errors");
        this.successfulToolCalls().setTitle("Successful Tool Calls");
        this.runtimeEventReports().setAssistantToolKit(this);
        this.setRuntimeEventGuard(SvRepeatGuard.clone().setLimit(this.maxConsecutiveRuntimeEventSends()));
        this.setToolErrorGuard(SvRepeatGuard.clone().setLimit(this.maxConsecutiveToolErrorSends()));
    }

    handleToolCallTagFromMessage (innerTagString, aMessage) {
        this.toolCalls().handleToolCallTagFromMessage(innerTagString, aMessage);
    }

    handleOrphanedToolCallTagFromMessage (innerTagString, aMessage, contextTagName) {
        this.toolCalls().handleOrphanedToolCallTagFromMessage(innerTagString, aMessage, contextTagName);
    }

    // A call runs when it is read from the streaming reply (tool timing
    // "stream": sounds, music) or once the reply is complete ("completion",
    // the default). Results go to the AI only after the reply is complete
    // and every blocking call has settled (sendCompletedToolCallResponses).

    async onToolCallAdded (toolCall) {
        if (!this.shouldProcessToolCalls() || toolCall.isCompleted()) return; // settled on arrival: a parse error, an unknown tool, a reused id
        if (toolCall.isOnStreamTool()) {
            // call immediately when seeing in content stream e.g. sfx, music, etc.
            await this.processToolCall(toolCall);
        }
    }

    onMessageComplete (aMsg) {
        //console.log(this.logPrefix(), ".onMessageComplete('" + aMsg.messageId() + "')");
        if (!this.shouldProcessToolCalls()) return;
        if (aMsg.isResponse()) {
            // Ai just completed a message, so we can process the tool calls that were queued for this (or any remaining previous) messages
            this.processQueuedToolCalls();
        }
    }

    onToolCallComplete (/*toolCall*/) {
        if (!this.shouldProcessToolCalls()) return;
        this.scheduleMethod("sendCompletedToolCallResponses", 0);
    }

    /**
     * @description Whether tool calls run here: the conversation's answer
     * (SvToolKitConversationProtocol), true with no conversation. A mirror
     * of a conversation run elsewhere answers false, so running the other
     * side's calls cannot fork the AI session.
     * @returns {Boolean}
     * @category Gating
     */
    shouldProcessToolCalls () {
        const conv = this.conversation();
        return conv ? conv.shouldProcessToolCalls() : true;
    }

    blockingCalls () {
        return this.toolCalls().incompleteCalls().filter((toolCall) => {
            return toolCall.isBlockingTool();
        });
    }

    /*
    activeAiResponses () {
        return this.conversation().activeResponses();
    }
    */

    hasUncompletedBlockingToolCalls () {
        const isBlocked = this.blockingCalls().length > 0;
        return isBlocked;
    }

    /**
     * Human-readable description of the blocking tool calls still preventing
     * user chat input, or null if none are pending. Model-side fact, surfaced
     * for diagnostics by the conversation when the chat input is gated.
     * @returns {String|null}
     * @category State
     */
    waitingOnDescription () {
        const calls = this.blockingCalls();
        if (calls.length === 0) {
            return null;
        }
        const parts = calls.map(c => {
            const id = c.callId();
            return (c.toolName() || "tool") + (id ? " (" + id + ")" : "") + " [" + c.status() + "]";
        });
        return parts.join(", ");
    }

    canSendResponsesNow () {
        const hasBlockers = this.hasUncompletedBlockingToolCalls();
        const aiIsResponding = this.conversation().hasActiveResponses();
        return !hasBlockers && !aiIsResponding;
    }

    async processQueuedToolCalls () {
        const queuedCalls = this.toolCalls().queuedCalls();
        for (const toolCall of queuedCalls) {
            if (!toolCall.isQueued()) {
                console.error("**ERROR**:", this.logPrefix(), "Tool call is not queued, it's '" + toolCall.status() + "', but we're processing queued tool calls");
            }
            // assert(toolCall.isQueued(), "sanity check: we're processing queued tool calls, but tool call status is not set to queued");
            await this.processToolCall(toolCall);
        }

        if (this.canSendResponsesNow()) {
            // we wait for all blocking tool calls (e.g. patches, etc.) to complete before sending the completed tool call responses
            // user responses should also be blocked until all blocking tool calls are complete
            this.scheduleMethod("sendCompletedToolCallResponses", 0);
        }
    }

    async processToolCall (toolCall) {
        if (toolCall.isCompleted()) { // might have had a parse error
            assert(toolCall.hasError(), "Tool call is completed but has no error");
            return;
        }

        await toolCall.makeCall();
    }

    completedCallsRequiringResponse () {
        return this.toolCalls().completedCalls().filter((toolCall) => {
            const result = toolCall.toolResult();
            return result && result.doesRequireResponse();
        });
    }

    // --- sending ---

    async sendCompletedToolCallResponses () {
        const completedCalls = this.toolCalls().completedCalls();
        const uncompletedBlockingToolCalls = this.blockingCalls();
        const activeResponses = this.conversation().activeResponses();

        if (activeResponses.length !== 0 || uncompletedBlockingToolCalls.length !== 0) {
            // we wait for all blocking tool calls (e.g. patches, etc.) to complete before sending the completed tool call responses
            // user responses should also be blocked until all blocking tool calls are complete
            return;
        }

        const callsNeedingResponse = this.callsPassingToolErrorGuard(this.completedCallsRequiringResponse());
        // a message goes out for tool results needing a response, or for a
        // wakeAI runtime event report; nextTurn reports never initiate a send —
        // they ride along when a message is going out anyway
        const willSendMessage = callsNeedingResponse.length > 0 || this.runtimeEventReports().hasWakeReports();

        if (willSendMessage) {
            const parts = [];
            if (callsNeedingResponse.length > 0) {
                this.toolErrorGuard().recordSend(this.toolErrorKeysOf(callsNeedingResponse));
                parts.push(this.composeResponseForToolCalls(completedCalls, this.toolErrorLoopNote(callsNeedingResponse)));
            }
            parts.push(...this.drainRuntimeEventBlocks());
            const speakerName = callsNeedingResponse.length > 0 ? "Tool Call Results" : "Runtime Events";
            this.newCallResponseMessage(speakerName, parts.join("\n\n"));
        }

        if (completedCalls.length > 0) {
            this.toolCalls().removeCalls(completedCalls);

            const failedCalls = completedCalls.filter((toolCall) => toolCall.hasError());
            const successfulCalls = completedCalls.filter((toolCall) => !toolCall.hasError());
            this.successfulToolCalls().addCalls(successfulCalls);
            this.failedToolCalls().addCalls(failedCalls);
        }

        // Past the early-return above, the gate is settled: nothing is
        // blocking, no response is active, and whether a message went out is
        // now final. Tell the conversation — for silent tool work, which sends
        // nothing, this is the only completion signal there is.
        this.notifyConversationOfSettledGate(willSendMessage);
    }

    /**
     * @description Reports a completed send-gate pass to the conversation
     * (SvConversation.onToolCallGateSettled). Advisory: a conversation that
     * doesn't implement the hook, or throws in it, must never break the tool
     * pipeline mid-drain.
     * @param {Boolean} didSendMessage
     * @category Sending
     */
    notifyConversationOfSettledGate (didSendMessage) {
        const conv = this.conversation();
        if (!conv) {
            return;
        }
        try {
            conv.onToolCallGateSettled(didSendMessage);
        } catch (e) {
            console.warn(this.logPrefix(), "onToolCallGateSettled failed:", e && e.message);
        }
    }

    newCallResponseMessage (speakerName, content) {
        const m = this.conversation().newUserMessage();
        m.setSpeakerName(speakerName || "Tool Call Results");
        m.setContent(content);
        m.setIsVisibleToUser(false);
        assert(!m.isVisibleToUser(), "Tool call results should not be visible to user");
        m.setIsComplete(true); // does this trigger a requestResponse by the conversation assistant?
        //const responseMessage = m.requestResponse();
        //await responseMessage.completionPromise();
        assert(m.isVisibleToUser() === false);
        m.setIsVisibleToUser = function (value) {
            assert(value === false, "Tool call results should not be visible to user");
        };
        //console.log(this.logPrefix(), ">>>>>>>>>>>>>>>>>>>>>>> created tool call results message with class: " + m.svType());
        return m;
    }

    /**
     * @description The reply's results, as one message: each call's result
     * (re-computed now, after every call of the reply ran — see
     * SvToolCall.refreshResultForSending), then the conversation's results note
     * when it has one (toolResultsNote — e.g. that the reply was already shown
     * in full, so the model continues rather than repeats it).
     * @param {Array<SvToolCall>} completedCalls
     * @param {String|null} [loopNote] - the tool-error loop guard's warning, if any
     * @returns {String}
     * @category Sending
     */
    composeResponseForToolCalls (completedCalls, loopNote = null) {
        const parts = [];
        completedCalls.forEach((toolCall) => {
            toolCall.refreshResultForSending();
            if (toolCall.toolResult().doesRequireResponse()) { // will skip silent responses
                parts.push(toolCall.toolResult().composeResponseString());
            }
        });
        [loopNote, this.toolResultsNote()].filter(note => note).forEach(note => parts.push(note));
        return "<tool-call-results>\n\n" + parts.join("\n\n") + "\n\n</tool-call-results>";
    }

    /**
     * @description The conversation's note for every results message, if it
     * defines one (an optional toolResultsNote hook); null otherwise.
     * @returns {String|null}
     * @category Sending
     */
    toolResultsNote () {
        const conv = this.conversation();
        return conv ? conv.toolResultsNote() : null;
    }

    /**
     * @description The largest result one tool call may send, in characters
     * of its JSON (~4 per token). A result is re-sent with every request
     * until its turn is filed away, so one unbounded read — a whole archive
     * at full detail (633 KB, 2026-10-30) — doubles every later request's
     * size and cost. A conversation may set its own (maxToolResultChars).
     * @returns {Number}
     * @category Sending
     */
    maxToolResultChars () {
        const conv = this.conversation();
        return conv ? conv.maxToolResultChars() : 64000;
    }

    removeAllToolCalls () {
        this.toolCalls().removeAllCalls();
        return this;
    }

}.initThisClass());
