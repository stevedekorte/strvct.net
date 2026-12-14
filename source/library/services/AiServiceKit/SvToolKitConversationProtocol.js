"use strict";

/**
 * @module library.services.AiServiceKit
 */

/**
 * @interface SvToolKitConversationProtocol
 * @extends Protocol
 * @classdesc What an SvAssistantToolKit asks of the conversation that owns
 * it. SvConversation conforms, with defaults; a subclass overrides the ones
 * it needs (a multiplayer guest's mirror returns false from
 * shouldProcessToolCalls, a chat adds a toolResultsNote). The toolkit used
 * to test for each with `typeof conv.x === "function"`.
 */
(class SvToolKitConversationProtocol extends Protocol {

    /**
     * @description Whether this conversation runs the AI's tool calls here.
     * False for a mirror of a conversation run elsewhere, where running them
     * would fork the AI session. Default true.
     * @returns {Boolean}
     * @category Tool Calls
     */
    shouldProcessToolCalls () {}

    /**
     * @description The toolkit's send gate finished a pass: nothing blocking,
     * no response active, and whether a message went out is final. The only
     * signal that silent tool work is done. Default: nothing.
     * @param {Boolean} didSendMessage - Whether the pass sent a results or runtime-event message.
     * @category Tool Calls
     */
    onToolCallGateSettled (didSendMessage) {}

    /**
     * @description A note added to every tool-results message, or null.
     * Default null.
     * @returns {String|null}
     * @category Tool Calls
     */
    toolResultsNote () {}

    /**
     * @description The largest result one tool call may send, in characters
     * of its JSON. A result is re-sent with every request until it is
     * filed away, so an unbounded one makes every later request larger.
     * Default 64,000 (~16k tokens).
     * @returns {Number}
     * @category Tool Calls
     */
    maxToolResultChars () {}

}.initThisClass());
