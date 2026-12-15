"use strict";

/**
 * @module library.services.AiServiceKit.Tools
 */

/**
 * @class SvAssistantToolKit_errorGuard
 * @extends SvAssistantToolKit
 * @classdesc The tool-error loop guard: a failure sent back to the AI the
 * same way three times in a row is sent with a note not to retry, and not
 * sent a fourth time (split from SvAssistantToolKit.js, unchanged).
 */
(class SvAssistantToolKit_errorGuard extends SvAssistantToolKit {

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

}.initThisCategory());
