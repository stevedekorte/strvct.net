"use strict";

/**
 * @module library.services.AiServiceKit.Tools.Calls
 */

/**
 * @class SvToolCall_results
 * @extends SvToolCall
 * @classdesc How a call settles: the result or error it sends the AI, its
 * size limit, warnings and reminders riding with it, and the error report
 * (split from SvToolCall.js, unchanged).
 */
(class SvToolCall_results extends SvToolCall {

    newToolResult () {
        const r = SvToolResult.clone();
        r.setCallId(this.callId());
        r.setToolName(this.toolName());
        r.setToolCall(this);
        if (this.warning()) {
            r.setWarning(this.warning());
        }
        if (this.reminder()) {
            r.setReminder(this.reminder());
        }
        return r;
    }

    /**
     * @description Re-computes a successful result through its resultRefresher,
     * once every call of the reply has run, so the result describes the state
     * the AI will act on — not the state partway through its own reply. A
     * refresher that throws leaves the result as it was.
     * @returns {SvToolCall} This instance.
     * @category Results
     */
    refreshResultForSending () {
        const refresher = this.resultRefresher();
        const result = this.toolResult();
        if (!refresher || !result || result.status() !== "success") {
            return this;
        }
        try {
            this.setRefreshedResult(refresher());
        } catch (e) {
            console.warn(this.logPrefix(), "result refresh failed for " + this.identifierDescription() + ":", e && e.message);
        }
        return this;
    }

    setRefreshedResult (resultValue) {
        const result = this.toolResult();
        const tooLarge = this.oversizedResultError(resultValue);
        if (tooLarge) {
            result.setResult(null);
            result.setStatus("failure");
            result.setError(tooLarge.message);
            return this;
        }
        result.setResult(resultValue);
        return this;
    }

    /**
     * @description A result too large to send (over the toolkit's
     * maxToolResultChars) fails its call instead, telling the AI to ask for
     * less; null when it fits.
     * @param {*} resultValue - The result's JSON value.
     * @returns {Error|null}
     * @category Results
     */
    oversizedResultError (resultValue) {
        const kit = this.toolCalls() ? this.toolCalls().assistantToolKit() : null;
        const limit = kit ? kit.maxToolResultChars() : Infinity;
        const size = (resultValue === undefined) ? 0 : JSON.stringify(resultValue).length;
        if (size <= limit) {
            return null;
        }
        return new Error("this call's result is " + Math.round(size / 1000) + "k characters, over the " + Math.round(limit / 1000)
            + "k a single tool result may send, so it was not sent. Ask for less: a narrower selection, a lower level of detail, or fewer items per call.");
    }

    /**
     * @description Attaches a warning to this call. Warnings ride back to the AI
     * inside the call's tool-call-result (for issues that don't fail the call,
     * e.g. a duplicate copy of the call found inside an ignored block). If the
     * result already exists (call settled, response not yet sent), the warning
     * is copied onto it directly.
     * @param {string} warningText - The warning to add.
     * @returns {SvToolCall} This instance.
     * @category Results
     */
    addWarning (warningText) {
        const combined = this.warning() ? (this.warning() + "\n" + warningText) : warningText;
        this.setWarning(combined);
        if (this.toolResult()) {
            this.toolResult().setWarning(combined);
        }
        return this;
    }

    /**
     * @description Attaches an advisory action reminder to this call — rides
     * back to the AI inside the tool-call-result's `reminder` field. Usually
     * set declaratively via the tool definition's resultReminderMethodName
     * (evaluated in handleCallSuccess), but tool implementations may also
     * call it directly for conditional, mid-call advisories.
     * @param {string} reminderText - The reminder to add.
     * @returns {SvToolCall} This instance.
     * @category Results
     */
    addReminder (reminderText) {
        const combined = this.reminder() ? (this.reminder() + "\n" + reminderText) : reminderText;
        this.setReminder(combined);
        if (this.toolResult()) {
            this.toolResult().setReminder(combined);
        }
        return this;
    }

    /**
     * @description If the tool definition declares a resultReminderMethodName,
     * call it on the tool target with this call and attach any non-empty
     * string it returns. Advisory only — a provider error must never fail a
     * successful call.
     * @category Results
     */
    applyDeclaredResultReminder () {
        try {
            const toolDef = this.toolDefinition();
            const methodName = toolDef && toolDef.resultReminderMethodName ? toolDef.resultReminderMethodName() : null;
            if (!methodName) {
                return;
            }
            const target = toolDef.toolTarget();
            const method = target ? target[methodName] : null;
            if (!method) {
                console.warn("[SvToolCall] resultReminderMethodName '" + methodName + "' not found on tool target for '" + this.toolName() + "'");
                return;
            }
            const text = method.call(target, this);
            if (Type.isString(text) && text.trim().length > 0) {
                this.addReminder(text);
            }
        } catch (e) {
            console.warn("[SvToolCall] result reminder provider failed for '" + this.toolName() + "':", e && e.message);
        }
    }

    /**
     * @description Reports the outcome. Inside a tool call's transaction this
     * runs outside it: the result, and the follow-up it sends the AI, must
     * survive a rollback of what the call did.
     * @param {*} resultValue
     * @category Results
     */
    handleCallSuccess (resultValue) {
        return SvTransactionContext.runOutside(() => this.reportCallSuccess(resultValue));
    }

    reportCallSuccess (resultValue) {
        try {
            Type.assertIsJsonType(resultValue);
        } catch (e) {
            console.error("Error asserting that resultValue is a JSON type: " + e.message);
            Type.assertIsJsonType(resultValue);
        }

        const tooLarge = this.oversizedResultError(resultValue);
        if (tooLarge) {
            return this.handleCallError(tooLarge);
        }

        this.setStatus("completed");

        this.applyDeclaredResultReminder();

        const r = this.newToolResult();
        r.setResult(resultValue);
        r.setStatus("success");
        this.setToolResult(r);
        this.toolCalls().onToolCallComplete(this);
    }

    handleCallError (e) {
        return SvTransactionContext.runOutside(() => this.reportCallError(e));
    }

    reportCallError (e) {
        this.setStatus("completed");

        if (!Type.isError(e)) {
            e = new Error("handleCallError requires an Error instance");
        }

        console.error("---- TOOLCALL ERROR: " + this.svType() + " Error handling tool call: " + e.message);
        const r = this.newToolResult();
        r.setStatus("failure");
        r.setError(e.message);
        if (e.extraMessage) {
            r.setExtraMessage(e.extraMessage);
        }
        this.setToolResult(r);
        this.toolCalls().onToolCallComplete(this);

        this.reportError(e);
    }

    /**
     * @description Sends the error to the error-report server, without
     * waiting. Never throws: reporting must not stop a call from settling. A
     * call with no tool definition (an unknown tool, unreadable JSON) has no
     * target to name; asking for one threw here, after the result was made
     * but before the call was registered (2026-12-14).
     * @param {Error} e
     * @category Reporting
     */
    reportError (e) {
        try {
            SvErrorReport.asyncSend(e, this.errorReportData(e)).catch(error => console.warn(this.logPrefix(), "tool error report failed:", error && error.message));
        } catch (error) {
            console.warn(this.logPrefix(), "tool error report failed:", error && error.message);
        }
    }

    errorReportData (e) {
        const data = {
            name: "ToolCallError",
            message: e.message,
            extraMessage: e.extraMessage || null,
            stack: e.stack ? String(e.stack) : null,
            toolCall: {
                toolName: this.toolName(),
                callId: this.callId(),
                status: this.status(),
                toolTarget: this.hasToolDefinition() ? this.toolTarget().svType() : null
            }
        };
        if (this.callJson()) {
            data.toolCall.parameters = this.callJson().parameters;
        }
        return data;
    }

    hasError () {
        const r = this.toolResult();
        return r !== null && r.hasError();
    }

    setCallResult (json) {
        // called by the tool method to set the result value
        this.handleCallSuccess(json);
        return this;
    }

    setCallError (error) {
        // called by the tool method to set the error value
        const normalizedError = Error.normalizeError(error);
        console.error(this.logPrefix() + "'" + this.toolName() + "' tool call failed with error: ", normalizedError.message);
        this.handleCallError(normalizedError);
        return this;
    }

    /**
     * @description The standard way for a tool method to report a server-side
     * invariant violation (the value validated structurally but is illegal —
     * out of range, references a missing entity, breaks a game rule). Fixes
     * the message shape so every invariant error tells the model the same
     * four things: which field, what it sent, what would be legal, and what
     * to do about it. Example:
     *   toolCall.invariantError({ field: "targetNumber", given: 500,
     *       legal: "1..30", hint: "use the DC from the check being made" });
     * → "invalid 'targetNumber': got 500; legal: 1..30. Use the DC from the
     *    check being made."
     * @param {Object} spec - { field, given, legal, hint } (all optional but
     *   at least one of field/legal/hint should be provided).
     * @returns {SvToolCall}
     * @category Tool Errors
     */
    invariantError (spec = {}) {
        return this.setCallError(new Error(this.invariantErrorMessage(spec)));
    }

    /**
     * @description Composes the standard invariant-violation message (pure —
     * see invariantError for the shape rationale and an example).
     * @param {Object} spec - { field, given, legal, hint }.
     * @returns {String}
     * @category Tool Errors
     */
    invariantErrorMessage ({ field, given, legal, hint } = {}) {
        const parts = [];
        parts.push(field ? ("invalid '" + field + "'") : "invariant violation");
        if (given !== undefined) {
            parts.push("got " + JSON.stringify(given));
        }
        if (legal !== undefined) {
            parts.push("legal: " + legal);
        }
        let msg = parts.join("; ") + ".";
        if (hint) {
            msg += " " + hint.charAt(0).toUpperCase() + hint.slice(1) + (hint.endsWith(".") ? "" : ".");
        }
        return msg;
    }

}.initThisCategory());
