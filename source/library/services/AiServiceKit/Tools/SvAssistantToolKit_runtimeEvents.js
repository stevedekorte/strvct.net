"use strict";

/**
 * @module library.services.AiServiceKit.Tools
 */

/**
 * @class SvAssistantToolKit_runtimeEvents
 * @extends SvAssistantToolKit
 * @classdesc Runtime event reports: events with no tool call to own them (a
 * response that failed to process, an edit the user made) queued to ride the
 * next message to the AI, or to wake it (split from SvAssistantToolKit.js,
 * unchanged).
 */
(class SvAssistantToolKit_runtimeEvents extends SvAssistantToolKit {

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

}.initThisCategory());
