"use strict";

/**
 * Shared fixture for TestAnchoredEphemeralBlock (not a test itself: the runner
 * only picks up Test*.js). One scripted turn — a player message, a GM reply
 * with a tool call, the tool result — composed into provider request bodies
 * through every chat service adapter, headlessly and without a network.
 *
 * Requires a booted strvct (SvGlobals on the global object).
 */

/**
 * Every loaded SvAiService subclass that can be instantiated, so a new
 * adapter is covered the day it is added.
 * @returns {Array<SvAiService>}
 */
function chatServices () {
    const services = [];
    SvGlobals.get("SvAiService").allSubclasses().forEach((cls) => {
        try {
            services.push(cls.shared());
        } catch (e) {
            // a class that cannot stand alone headlessly (abstract, needs config)
        }
    });
    return services;
}

/** A conversation with the system prompt and, unless withOpener is false, the GM's opening. */
function newConversation (service, withOpener = true) {
    const conv = SvGlobals.get("SvAiConversation").clone();
    conv.service = () => service;
    conv.chatRequestClass = () => SvGlobals.get("SvAiRequest"); // as preparedBody: every adapter, chat or not, prepares the generic request
    addMessage(conv, "system", "System prompt: run the game. <stable-prefix-end/> World: the Saltmarsh.");
    if (!withOpener) {
        return conv;
    }
    addMessage(conv, "assistant", "Welcome, Ann. <tool-call>\n{\"callId\": \"call_0\", \"toolName\": \"patchClientState\", \"parameters\": {}}\n</tool-call>"); // a silent call: the callId note is on from the first request
    return conv;
}

function addMessage (conv, role, content) {
    const m = SvGlobals.get("SvAiMessage").clone();
    m.setRole(role);
    m.setContent(content);
    m.setIsComplete(true); // before setConversation, so onComplete never schedules
    m.setConversation(conv);
    conv.addSubnode(m);
    return m;
}

function addPlayerTurn (conv, text = "I open the door.") {
    return addMessage(conv, "user", text);
}

function addGmReplyAndToolResult (conv, callNumber = 1) {
    const callId = "call_" + callNumber;
    addMessage(conv, "assistant", "The door creaks. <tool-call>\n{\"callId\": \"" + callId + "\", \"toolName\": \"rollRequest\", \"parameters\": {}}\n</tool-call>");
    return addMessage(conv, "user", "<tool-call-result>\n{\"callId\": \"" + callId + "\", \"toolName\": \"rollRequest\", \"result\": {\"total\": 14}, \"status\": \"success\"}\n</tool-call-result>");
}

/** The request message dicts the conversation composes (before any adapter). */
function composedDicts (conv) {
    return conv.onFilterJsonHistory(conv.composeJsonHistory(conv.messages().slice()));
}

/** The adapter-prepared request body, as sent (local fields stripped). */
function preparedBody (conv, service) {
    const request = SvGlobals.get("SvAiRequest").clone();
    request.setBodyJson({ model: "fixture-model", messages: composedDicts(conv) });
    service.prepareToSendRequest(request);
    request.stripLocalMessageFields();
    return request.bodyJson();
}

/**
 * One request through the real send path, without a network: a response
 * message composes it (SvAiResponseMessage.newRequest — the anchored block
 * rides the request), the adapter prepares it, onRequestBegin goes out, and,
 * unless accepted is false, the provider "accepts" it (SvAiRequest.noteAccepted,
 * what the first streamed content does) — which commits the block to the
 * conversation. The response message leaves the history again, so the
 * caller adds the reply it wants. Returns the body as sent.
 */
function sendRequest (conv, service, accepted = true) {
    const response = SvGlobals.get("SvAiResponseMessage").clone();
    response.setRole("assistant");
    response.setConversation(conv);
    conv.addSubnode(response);
    const request = response.newRequest();
    conv.removeSubnode(response);
    service.prepareToSendRequest(request);
    request.stripLocalMessageFields();
    request.sendDelegateMessage("onRequestBegin");
    if (accepted) {
        request.noteAccepted();
    }
    return request.bodyJson();
}

function preparedBodyString (conv, service) {
    return JSON.stringify(preparedBody(conv, service));
}

/**
 * The body's messages as { role, text } in order, whatever the provider's
 * shape (Gemini contents/parts, or messages/content as a string or blocks).
 */
function requestTexts (body) {
    const list = Array.isArray(body.contents) ? body.contents : body.messages;
    return list.map((m) => ({ role: m.role, text: textOf(m.parts || m.content) }));
}

function textOf (content) {
    if (typeof content === "string") {
        return content;
    }
    return content.map(part => part.text || "").join("");
}

/**
 * The body as a provider's prefix cache sees it: Anthropic's cache_control
 * marks say where to write, they are not part of the cached content, and
 * they move every request — so they are removed, and a string content is
 * written as the one text block the API reads it as.
 */
function cacheIdentityString (body) {
    const copy = JSON.parse(JSON.stringify(body));
    const list = Array.isArray(copy.contents) ? copy.contents : copy.messages;
    list.forEach((m) => {
        if (m.content !== undefined) {
            m.content = (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content)
                .map(part => { delete part.cache_control; return part; });
        }
    });
    return JSON.stringify(list);
}

module.exports = {
    chatServices,
    newConversation,
    addMessage,
    addPlayerTurn,
    addGmReplyAndToolResult,
    composedDicts,
    preparedBody,
    preparedBodyString,
    sendRequest,
    requestTexts,
    cacheIdentityString
};
