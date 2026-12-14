#!/usr/bin/env node

"use strict";

/**
 * Headless test: a tool call from the reply's tag to the results message.
 * A target declares toolable methods; the toolkit is given each call's tag
 * text as the parser would, and the results message it sends is read back.
 * Covers the timings (stream runs at once, completion waits for the reply),
 * silent and sent results, a method that throws, a call settled later (and
 * holding the results until it is), JSON that cannot be read, an unknown
 * tool, parameters that break the schema, a reused callId, the tool-error
 * loop guard, and a conversation that does not run tool calls.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestToolCallPipeline.js
 */

const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

let passed = 0;
let failed = 0;
function check (condition, message) {
    if (condition) {
        passed++;
        console.log("  \x1b[32m✓\x1b[0m " + message);
    } else {
        failed++;
        console.log("  \x1b[31m✗\x1b[0m " + message);
    }
}

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    for (const rel of ["SvGlobals.js", "SvPlatform.js", "StrvctFile.js", "SvBootLoader.js"]) {
        await bootFile(path.join("source/boot", rel));
    }
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

const settle = () => new Promise(resolve => setTimeout(resolve, 30));

function defineTarget () {
    (class TestToolTarget extends SvGlobals.get("SvNode") {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("ran", null);
                slot.setSlotType("Array");
                slot.setAllowsNullValue(true);
            }
            {
                const slot = this.newSlot("heldCall", null);
                slot.setSlotType("Object");
                slot.setAllowsNullValue(true);
            }
        }

        init () {
            super.init();
            this.setRan([]);
            return this;
        }

        initPrototype () {
            {
                const tool = this.methodNamed("echo");
                tool.setDescription("Answers its text.");
                tool.addParameter("text", "string", "The text to answer.");
                tool.setReturnTypes(["object"]);
                tool.setIsToolable(true);
                tool.setIsSilentSuccess(false);
            }
            {
                const tool = this.methodNamed("beep");
                tool.setDescription("Plays a beep at once.");
                tool.setReturnTypes(["null"]);
                tool.setIsToolable(true);
                tool.setToolTiming("stream");
                tool.setIsBlockingTool(false);
            }
            {
                const tool = this.methodNamed("note");
                tool.setDescription("Notes something; the AI hears nothing back.");
                tool.addParameter("text", "string", "What to note.");
                tool.setReturnTypes(["null"]);
                tool.setIsToolable(true);
            }
            {
                const tool = this.methodNamed("explode");
                tool.setDescription("Always fails.");
                tool.setReturnTypes(["null"]);
                tool.setIsToolable(true);
            }
            {
                const tool = this.methodNamed("askPlayer");
                tool.setDescription("Waits for the player.");
                tool.setReturnTypes(["object"]);
                tool.setIsToolable(true);
                tool.setIsSilentSuccess(false);
                tool.setIsExternallyCompletedTool(true);
            }
        }

        echo (call) {
            this.ran().push("echo");
            call.setCallResult({ echo: call.parametersDict().text });
        }

        beep (call) {
            this.ran().push("beep");
            call.setCallResult(null);
        }

        note (call) {
            this.ran().push("note");
            call.setCallResult(null);
        }

        explode () {
            this.ran().push("explode");
            throw new Error("boom");
        }

        askPlayer (call) {
            this.ran().push("askPlayer");
            this.setHeldCall(call);
        }
    }).initThisClass();
}

/** A conversation that keeps the messages the toolkit sends it. */
function newConversation (options = {}) {
    const sent = [];
    const settles = [];
    const conversation = {
        sent,
        settles,
        shouldProcessToolCalls: () => options.processes !== false,
        onToolCallGateSettled: (didSend) => settles.push(didSend),
        toolResultsNote: () => null,
        maxToolResultChars: () => 64000,
        hasActiveResponses: () => false,
        activeResponses: () => [],
        newUserMessage () {
            const message = { content: null, speakerName: null, isVisible: true };
            message.setSpeakerName = (v) => { message.speakerName = v; };
            message.setContent = (v) => { message.content = v; };
            message.setIsVisibleToUser = (v) => { message.isVisible = v; };
            message.isVisibleToUser = () => message.isVisible;
            message.setIsComplete = () => {};
            sent.push(message);
            return message;
        }
    };
    return conversation;
}

function newKit (options) {
    const kit = SvGlobals.get("SvAssistantToolKit").clone();
    const conversation = newConversation(options);
    kit.conversation = () => conversation; // the slot is typed
    const target = SvGlobals.get("TestToolTarget").clone();
    kit.toolDefinitions().addToolsForInstance(target);
    return { kit, conversation, target };
}

const reply = { isResponse: () => true };

function tag (toolName, callId, parameters = {}) {
    return JSON.stringify({ toolName, callId, parameters });
}

/** Reads a tag as the parser would; answers the call, or the error it threw. */
function read (kit, tagText) {
    try {
        return kit.handleToolCallTagFromMessage(tagText, null) || kit.toolCalls().subnodes().last();
    } catch (error) {
        return error;
    }
}

async function finishReply (kit) {
    kit.onMessageComplete(reply);
    await settle();
}

function lastSent (conversation) {
    return conversation.sent.last() ? conversation.sent.last().content : "";
}

function quietErrorReports () {
    SvGlobals.get("SvToolCall").prototype.reportError = function () {};
    const SvErrorReport = SvGlobals.get("SvErrorReport");
    if (SvErrorReport) {
        SvErrorReport.asyncSend = () => Promise.resolve();
    }
}

async function checkTimings () {
    console.log("\nTimings");
    const { kit, conversation, target } = newKit();
    read(kit, tag("beep", "call_1"));
    await settle();
    check(target.ran().includes("beep"), "a stream tool runs as soon as its tag is read");
    read(kit, tag("echo", "call_2", { text: "hi" }));
    await settle();
    check(!target.ran().includes("echo"), "a completion tool waits for the reply to complete");
    await finishReply(kit);
    check(target.ran().includes("echo"), "…and runs when it does");
    const content = lastSent(conversation);
    check(conversation.sent.length === 1 && /<tool-call-results>/.test(content), "one results message goes out");
    check(/"callId": "call_2"/.test(content) && /"echo": "hi"/.test(content), "it carries the echo's result");
    check(!/call_1/.test(content), "…and not the silent beep's");
    check(!/extraMessage/.test(content), "a success carries no extraMessage field");
    check(conversation.sent[0].isVisibleToUser() === false, "the results message is not shown to the user");
    check(kit.toolCalls().subnodes().length === 0 && kit.successfulToolCalls().subnodes().length === 2, "sent calls move to the successful list");
}

async function checkSilence () {
    console.log("\nSilent work sends nothing");
    const { kit, conversation, target } = newKit();
    read(kit, tag("note", "call_1", { text: "x" }));
    await finishReply(kit);
    check(target.ran().includes("note"), "the silent call ran");
    check(conversation.sent.length === 0, "no message went out");
    check(conversation.settles.includes(false), "the conversation heard the gate settle with nothing sent");
}

async function checkFailures () {
    console.log("\nFailures go back to the AI");
    const { kit, conversation } = newKit();
    read(kit, tag("explode", "call_1"));
    await finishReply(kit);
    const content = lastSent(conversation);
    check(/"status": "failure"/.test(content) && /boom/.test(content), "a method that throws sends its error");
    check(kit.failedToolCalls().subnodes().length === 1, "…and the call moves to the failed list");

    const bad = newKit();
    read(bad.kit, "{ \"toolName\": \"echo\", \"callId\": \"call_7\", \"parameters\": { \"text\": ");
    await finishReply(bad.kit);
    check(/call_7/.test(lastSent(bad.conversation)) && /"status": "failure"/.test(lastSent(bad.conversation)), "JSON that cannot be read is answered as a failure for its callId");
    check(/Please fix the call string/.test(lastSent(bad.conversation)) && /echo_SvToolCall/.test(lastSent(bad.conversation)), "…telling the AI to fix it, with the tool's schema (its extraMessage)");
    check(!/"error": "null"/.test(lastSent(bad.conversation)) && /not valid JSON/.test(lastSent(bad.conversation)), "…and its error says the JSON is not valid, not \"null\"");

    const wrong = newKit();
    read(wrong.kit, tag("echo", "call_1", { text: 5 }));
    await finishReply(wrong.kit);
    check(!wrong.target.ran().includes("echo") && /"status": "failure"/.test(lastSent(wrong.conversation)), "parameters that break the schema fail without running");

    const unknown = newKit();
    const answer = read(unknown.kit, tag("noSuchTool", "call_1"));
    await finishReply(unknown.kit);
    check(!(answer instanceof Error), "an unknown tool does not throw" + (answer instanceof Error ? ": " + answer.message : ""));
    check(/noSuchTool/.test(lastSent(unknown.conversation)) && /"status": "failure"/.test(lastSent(unknown.conversation)), "…it is answered as a failure naming the tool");
}

async function checkReusedCallId () {
    console.log("\nA reused callId");
    const { kit, conversation, target } = newKit();
    read(kit, tag("echo", "call_1", { text: "a" }));
    read(kit, tag("note", "call_1", { text: "b" }));
    await finishReply(kit);
    const content = lastSent(conversation);
    check(!target.ran().includes("note"), "a different call reusing an id does not run");
    check(/already in use/.test(content), "…and is answered with an error saying so");
}

async function checkHeldCall () {
    console.log("\nA call settled later holds the results");
    const { kit, conversation, target } = newKit();
    read(kit, tag("askPlayer", "call_1"));
    read(kit, tag("echo", "call_2", { text: "x" }));
    await finishReply(kit);
    check(target.heldCall() !== null && conversation.sent.length === 0, "nothing is sent while the player's call is open");
    check(kit.hasUncompletedBlockingToolCalls() && /askPlayer/.test(kit.waitingOnDescription()), "the toolkit says what it is waiting on: " + kit.waitingOnDescription());
    target.heldCall().setCallResult({ roll: 17 });
    await settle();
    const content = lastSent(conversation);
    check(conversation.sent.length === 1 && /"roll": 17/.test(content) && /"echo": "x"/.test(content), "once it settles, both results go out together");
}

async function checkErrorLoopGuard () {
    console.log("\nThe same failure, again and again");
    const { kit, conversation } = newKit();
    for (let i = 1; i <= 4; i++) {
        read(kit, tag("explode", "call_" + i));
        await finishReply(kit);
    }
    check(conversation.sent.length === 3, "the failure is sent three times, not a fourth (" + conversation.sent.length + ")");
    check(/Do not retry it/.test(conversation.sent[2].content), "the third tells the AI not to retry");
}

async function checkMirror () {
    console.log("\nA conversation that does not run tool calls");
    const { kit, conversation, target } = newKit({ processes: false });
    read(kit, tag("beep", "call_1"));
    read(kit, tag("echo", "call_2", { text: "x" }));
    await finishReply(kit);
    check(target.ran().length === 0 && conversation.sent.length === 0, "nothing runs and nothing is sent");
}

(async () => {
    await boot();
    defineTarget();
    quietErrorReports();
    await checkTimings();
    await checkSilence();
    await checkFailures();
    await checkReusedCallId();
    await checkHeldCall();
    await checkErrorLoopGuard();
    await checkMirror();
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed ? 1 : 0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
