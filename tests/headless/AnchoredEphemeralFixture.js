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

function newConversation (service) {
    const conv = SvGlobals.get("SvAiConversation").clone();
    conv.service = () => service;
    addMessage(conv, "system", "System prompt: run the game. <stable-prefix-end/> World: the Saltmarsh.");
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
    requestTexts,
    cacheIdentityString
};
