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

    // --- runtime event reports ---
    // The engine→AI feedback queue: events with no owning tool call (response
    // handling exceptions, player edits, roster changes, housekeeping) are
    // queued as SvRuntimeEventReport instances and drained into the same
    // invisible user message as tool-call results. Enqueuing never sends;
    // timing and gating belong entirely to sendCompletedToolCallResponses.
    // See docs: Plans/Runtime Event Reports.

    maxConsecutiveRuntimeEventSends () {
        return 3;
    }

    /**
     * @description Creates an unqueued report stamped with this kit's context.
     * Configure it (setType/setInfo/setImmediacy) then pass it to
     * addRuntimeEventReport. Creation does not enqueue — coalescing needs the
     * configured report.
     * @returns {SvRuntimeEventReport}
     * @category Runtime Events
     */
    newRuntimeEventReport () {
        const report = SvRuntimeEventReport.clone();
        report.setConversation(this.conversation());
        report.setTimestamp(Date.now());
        return report;
    }

    /**
     * @description Coalesces the report against the queue and enqueues it.
     * Never sends. A wakeAI report schedules the send gate, so an idle kit
     * initiates a turn; nextTurn reports ride whatever message next goes out.
     * Mirror/client conversations (shouldProcessToolCalls false) never queue.
     * @param {SvRuntimeEventReport} report
     * @returns {SvRuntimeEventReport|null} the pending report, or null if gated/suppressed
     * @category Runtime Events
     */
    addRuntimeEventReport (report) {
        if (!this.shouldProcessToolCalls()) {
            return null;
        }

        // the factory stamps these; stamp here too so a directly-cloned report isn't broken
        if (report.conversation() === null) {
            report.setConversation(this.conversation());
        }
        if (report.timestamp() === null) {
            report.setTimestamp(Date.now());
        }

        // loop guard: a wakeAI report can ping-pong (report -> AI re-runs ->
        // same event recurs). After N consecutive drains containing the same
        // coalesceKey, stop reporting instead of spinning.
        const key = report.coalesceKey();
        if (this.runtimeEventGuard().isAtLimit(key)) {
            console.error(this.logPrefix(), "runtime event report suppressed after " + this.runtimeEventGuard().countOf(key) + " consecutive sends (likely a report/response loop): " + key);
            return null;
        }

        const pendingReport = this.runtimeEventReports().addReport(report);
        if (pendingReport.isWakeAI()) {
            this.scheduleMethod("sendCompletedToolCallResponses", 0);
        }
        return pendingReport;
    }

    /**
     * @description Convenience for the engine-internal exception source:
     * wraps a caught Error into a wakeAI responseProcessingError report.
     * @param {Error} error
     * @param {Object} [info] - extra occurrence/attribution fields (tag, phase, excerpt, source, ...)
     * @returns {SvRuntimeEventReport|null}
     * @category Runtime Events
     */
    addRuntimeError (error, info = {}) {
        const report = this.newRuntimeEventReport();
        report.setType("responseProcessingError");
        report.setImmediacy("wakeAI");
        const message = (error && error.message) ? error.message : String(error);
        report.setInfo(Object.assign({ message: message }, info));
        return this.addRuntimeEventReport(report);
    }

    /**
     * @description Empties the queue into `<runtime-event>` blocks for a
     * message about to go out, and counts the send for the loop guard.
     * @returns {Array<String>}
     * @category Runtime Events
     */
    drainRuntimeEventBlocks () {
        const drainedReports = this.runtimeEventReports().pendingReports();
        this.runtimeEventReports().removeReports(drainedReports);
        this.runtimeEventGuard().recordSend(drainedReports.map(r => r.coalesceKey()));
        return drainedReports.map(r => r.composeRuntimeEventBlock());
    }

    /**
     * @description The "ride the next user chat turn" leg of nextTurn: when
     * a user message is about to request a reply and reports are queued,
     * they go out as one invisible message after it. That message's
     * completion requests the reply, so the turn's request carries the
     * user's line and the reports together.
     * @returns {Boolean} true when a reports message went out and now drives the turn
     * @category Runtime Events
     */
    sendRuntimeEventReportsWithUserTurn () {
        if (!this.shouldProcessToolCalls() || this.runtimeEventReports().pendingReports().length === 0) {
            return false;
        }
        this.newCallResponseMessage("Runtime Events", this.drainRuntimeEventBlocks().join("\n\n"));
        return true;
    }

    // --- tool-error loop guard ---
    // A failed call's error goes back to the AI, which may send the same call
    // again. When the failure depends only on the state (and a rollback puts
    // the state back exactly), it repeats identically, and each round is a
    // paid turn. The third consecutive results message carrying the same
    // failure tells the AI to stop retrying it; a fourth is not sent at all,
    // which ends the turn. A results message without that failure breaks
    // its streak. Plans/Client Transactions, *Loops*.

    maxConsecutiveToolErrorSends () {
        return 3;
    }

    /**
     * @description The guard's key for a failed call: its tool and its
     * error, so the same failure on a different target counts separately
     * when the error names the target (patch paths do).
     * @param {SvToolCall} toolCall
     * @returns {String}
     * @category Tool Error Guard
     */
    toolErrorKey (toolCall) {
        return toolCall.toolName() + ": " + toolCall.toolResult().error();
    }

    /**
     * @description The failures among calls, as guard keys.
     * @param {Array<SvToolCall>} calls
     * @returns {Set<String>}
     * @category Tool Error Guard
     */
    toolErrorKeysOf (calls) {
        return new Set(calls.filter(call => call.hasError()).map(call => this.toolErrorKey(call)));
    }

    /**
     * @description Whether sending these results would continue a loop:
     * every one is a failure already sent the maximum number of times in a row.
     * @param {Array<SvToolCall>} calls
     * @returns {Boolean}
     * @category Tool Error Guard
     */
    isToolErrorLoop (calls) {
        return calls.length > 0 && calls.every(call => call.hasError() && this.toolErrorGuard().isAtLimit(this.toolErrorKey(call)));
    }

    /**
     * @description The calls whose results should go to the AI: all of them,
     * or none when they would continue a loop. A cut loop's streaks are
     * cleared, so the AI's next attempt (after the player's next turn) is
     * reported again.
     * @param {Array<SvToolCall>} calls
     * @returns {Array<SvToolCall>}
     * @category Tool Error Guard
     */
    callsPassingToolErrorGuard (calls) {
        if (!this.isToolErrorLoop(calls)) {
            return calls;
        }
        const keys = this.toolErrorKeysOf(calls);
        console.error(this.logPrefix(), "tool-call results not sent: the same failure " + this.maxConsecutiveToolErrorSends() + " times in a row (likely a retry loop): " + Array.from(keys).join(" | "));
        this.toolErrorGuard().forget(keys);
        return [];
    }

    /**
     * @description The note added to a results message whose failure has
     * reached the limit, or null.
     * @param {Array<SvToolCall>} sentCalls
     * @returns {String|null}
     * @category Tool Error Guard
     */
    toolErrorLoopNote (sentCalls) {
        const max = this.maxConsecutiveToolErrorSends();
        const repeated = Array.from(this.toolErrorKeysOf(sentCalls)).filter(key => this.toolErrorGuard().isAtLimit(key));
        if (repeated.length === 0) {
            return null;
        }
        return "Note: the same tool call has now failed the same way " + max + " times in a row (" + repeated.map(key => key.split(":")[0]).join(", ") + "). Do not retry it. Continue without it, and if it matters, tell the player briefly what could not be done.";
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
