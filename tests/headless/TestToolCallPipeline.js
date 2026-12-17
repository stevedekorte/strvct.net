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
 * loop guard, a conversation that does not run tool calls, and a tool
 * method that answers its result instead of settling the call.
 *
 * Object messages: the verb (setIsObjectMessageVerb) delivers { target,
 * message: { method, args } } through SvObjectMessageDispatcher. A message
 * answers its result; each refusal (no such target, not one of the type's
 * messages, another type's message, args that do not fit, a method that
 * throws) says what was wrong and what would have worked; options declared
 * on a message apply to its call, and the verb's apply otherwise.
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
                tool.addOptionalParameter("loudly", "boolean", "OPTIONAL. Answer in capitals.");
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
                const tool = this.methodNamed("addUp");
                tool.setDescription("Adds two numbers, answering the sum.");
                tool.addParameter("a", "number", "A number.");
                tool.addParameter("b", "number", "Another.");
                tool.setReturnTypes(["object"]);
                tool.setIsToolable(true);
                tool.setIsSilentSuccess(false);
            }
            {
                const tool = this.methodNamed("addUpLater");
                tool.setDescription("Adds two numbers after an await, answering the sum.");
                tool.addParameter("a", "number", "A number.");
                tool.addParameter("b", "number", "Another.");
                tool.setReturnTypes(["object"]);
                tool.setIsToolable(true);
                tool.setIsSilentSuccess(false);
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
            const p = call.parametersDict();
            call.setCallResult({ echo: p.loudly ? p.text.toUpperCase() : p.text });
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

        addUp (call) {
            const p = call.parametersDict();
            return { sum: p.a + p.b };
        }

        async addUpLater (call) {
            await Promise.resolve();
            const p = call.parametersDict();
            return { sum: p.a + p.b };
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

const errorReports = [];

/** Error reports are kept here instead of sent; the rest of reporting runs (a stub of it hid a throw there). */
function keepErrorReports () {
    SvGlobals.get("SvErrorReport").asyncSend = (error, data) => {
        errorReports.push(data);
        return Promise.resolve();
    };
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
    check(Boolean(unknown.kit.failedToolCalls().toolCallWithId("call_1")), "…the call is registered, and filed with the failures once answered");
    check(errorReports.some(r => r.toolCall && r.toolCall.toolName === "noSuchTool" && r.toolCall.toolTarget === null), "…and its error report names no target");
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

async function checkAnswers () {
    console.log("\nA tool method may answer its result");
    const { kit, conversation } = newKit();
    read(kit, tag("addUp", "call_1", { a: 2, b: 3 }));
    read(kit, tag("addUpLater", "call_2", { a: 4, b: 5 }));
    await finishReply(kit);
    const content = lastSent(conversation);
    check(/"sum": 5/.test(content), "a synchronous method's answer is its result");
    check(/"sum": 9/.test(content), "…and so is an async method's");
}

async function checkParameters () {
    console.log("\nA tool's parameters are required unless declared optional, and no others");
    const schema = SvGlobals.get("TestToolTarget").prototype.echo.paramsSchema(new Set());
    check(JSON.stringify(schema.required) === "[\"text\"]" && schema.additionalProperties === false, "the definition the AI reads lists the required one and allows no others");
    check(!("required" in SvGlobals.get("TestToolTarget").prototype.beep.paramsSchema(new Set())), "…and a tool with none lists none");

    const missing = newKit();
    read(missing.kit, tag("echo", "call_1", {}));
    await finishReply(missing.kit);
    check(!missing.target.ran().includes("echo") && /"status": "failure"/.test(lastSent(missing.conversation)) && /text/.test(lastSent(missing.conversation)),
        "a call leaving out a required parameter fails without running, naming it");

    const bare = newKit();
    read(bare.kit, JSON.stringify({ toolName: "echo", callId: "call_1" }));
    await finishReply(bare.kit);
    check(!bare.target.ran().includes("echo") && /"status": "failure"/.test(lastSent(bare.conversation)), "…and so does one with no parameters at all");

    const optional = newKit();
    read(optional.kit, tag("echo", "call_1", { text: "hi" }));
    read(optional.kit, tag("echo", "call_2", { text: "hi", loudly: true }));
    await finishReply(optional.kit);
    check(/"echo": "hi"/.test(lastSent(optional.conversation)) && /"echo": "HI"/.test(lastSent(optional.conversation)), "an optional parameter may be left out or given");

    const misspelled = newKit();
    read(misspelled.kit, tag("echo", "call_1", { text: "hi", loud: true }));
    await finishReply(misspelled.kit);
    const content = lastSent(misspelled.conversation);
    check(!misspelled.target.ran().includes("echo") && /'loud' is not a parameter of echo/.test(content) && /legal: text, loudly\?/.test(content),
        "a misspelled parameter is refused by name, listing the declared ones (" + (content.match(/invalid 'parameters'[^"]*/) || ["none"])[0].slice(0, 160) + ")");

    const none = newKit();
    read(none.kit, tag("beep", "call_1", { volume: 3 }));
    await settle();
    await finishReply(none.kit);
    check(!none.target.ran().includes("beep") && /\(beep takes no parameters\)/.test(lastSent(none.conversation)), "a parameter to a tool that takes none is refused");

    const empty = newKit();
    read(empty.kit, tag("beep", "call_1", {}));
    await settle();
    check(empty.target.ran().includes("beep"), "…and empty parameters are not");
}

// --- object messages ---

function defineMessageTargets () {
    const SvJsonIdNode = SvGlobals.get("SvJsonIdNode");

    (class TestMsgDoor extends SvJsonIdNode {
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
                const m = this.methodNamed("open");
                m.setDescription("Opens the door.");
                m.setReturnTypes(["object"]);
                m.setCallableBy(["ai"]);
            }
            {
                const m = this.methodNamed("lock");
                m.setDescription("Locks the door with a key.");
                m.addParameter("key", "string", "The key's name.");
                m.addOptionalParameter("turns", "integer", "How many turns of the key.");
                m.setReturnTypes(["object"]);
                m.setCallableBy(["ai"]);
            }
            {
                const m = this.methodNamed("slam");
                m.setDescription("Slams the door.");
                m.setReturnTypes(["object"]);
                m.setCallableBy(["ai"]);
            }
            {
                const m = this.methodNamed("chime");
                m.setDescription("Rings the door chime at once; the AI hears nothing back.");
                m.setReturnTypes(["null"]);
                m.setCallableBy(["ai"]);
                m.setToolTiming("stream");
                m.setIsSilentSuccess(true);
                m.setIsBlockingTool(false);
            }
            {
                const m = this.methodNamed("holdOpen");
                m.setDescription("Holds the door until a player lets go.");
                m.setReturnTypes(["object"]);
                m.setCallableBy(["ai"]);
                m.setIsExternallyCompletedTool(true);
            }
            {
                const m = this.methodNamed("knock"); // described, but not a message
                m.setDescription("Knocks.");
                m.setReturnTypes(["object"]);
            }
        }
        open () {
            this.ran().push("open");
            return { opened: true };
        }
        lock (args) {
            return { lockedWith: args.key, turns: args.turns || 1 };
        }
        slam () {
            throw new Error("the hinges are rusted");
        }
        chime () {
            this.ran().push("chime");
            return null;
        }
        holdOpen (args, call) {
            this.setHeldCall(call);
        }
        knock () {
            return { knocked: true };
        }
    }).initThisClass();

    (class TestMsgChest extends SvJsonIdNode {
        initPrototype () {
            {
                const m = this.methodNamed("unlock");
                m.setDescription("Unlocks the chest.");
                m.addParameter("code", "integer", "The combination.");
                m.setReturnTypes(["object"]);
                m.setCallableBy(["ai"]);
            }
            {
                const m = this.methodNamed("copyLook");
                m.setDescription("Copies a door's look, described by value.");
                m.addParameter("look", "TestMsgDoor", "The look to copy.");
                m.setReturnTypes(["object"]);
                m.setCallableBy(["ai"]);
            }
        }
        copyLook (args) {
            return { copied: args.look };
        }
        unlock (args) {
            return { unlocked: args.code === 42 };
        }
    }).initThisClass();

    (class TestMsgRoom extends SvJsonIdNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("door", null);
                slot.setSlotType("Object");
                slot.setAllowsNullValue(true);
            }
            {
                const slot = this.newSlot("chest", null);
                slot.setSlotType("Object");
                slot.setAllowsNullValue(true);
            }
        }
        initPrototype () {
            const tool = this.methodNamed("sendObjectMessage");
            tool.setDescription("Sends a message to an object in the room.");
            tool.addParameter("target", "string", "The object's jsonId.");
            tool.addParameter("message", "object", "{ method, args? }");
            tool.setReturnTypes(["object"]);
            tool.setIsToolable(true);
            tool.setIsSilentSuccess(false);
            tool.setIsBlockingTool(true);
            tool.setIsObjectMessageVerb(true);
        }
        nextJsonDescendants () {
            return [this.door(), this.chest()];
        }
        async sendObjectMessage (call) {
            await this.dispatcher().asyncDispatch(call);
        }
        dispatcher () {
            return SvGlobals.get("SvObjectMessageDispatcher").clone().setRoot(this).setExposedClasses([SvGlobals.get("TestMsgDoor"), SvGlobals.get("TestMsgChest")]);
        }
    }).initThisClass();
}

function newRoomKit () {
    const kit = SvGlobals.get("SvAssistantToolKit").clone();
    const conversation = newConversation();
    kit.conversation = () => conversation; // the slot is typed
    const room = SvGlobals.get("TestMsgRoom").clone().setJsonId("room1");
    room.setDoor(SvGlobals.get("TestMsgDoor").clone().setJsonId("door1"));
    room.setChest(SvGlobals.get("TestMsgChest").clone().setJsonId("chest1"));
    kit.toolDefinitions().addToolsForInstance(room);
    return { kit, conversation, room };
}

function message (callId, target, method, args) {
    const msg = args === undefined ? { method } : { method, args };
    return tag("sendObjectMessage", callId, { target, message: msg });
}

/** Sends one message in its own reply; answers the results message. */
async function sendOne (target, method, args) {
    const { kit, conversation } = newRoomKit();
    read(kit, message("call_1", target, method, args));
    await finishReply(kit);
    return lastSent(conversation);
}

async function checkMessages () {
    console.log("\nObject messages");
    check(/"opened": true/.test(await sendOne("door1", "open")), "a message answers its result");
    check(/"lockedWith": "brass"/.test(await sendOne("door1", "lock", { key: "brass" })), "…with its args");
    check(/"unlocked": true/.test(await sendOne("chest1", "unlock", { code: 42 })), "another type's message, on its own target");
    const names = SvGlobals.get("SvObjectMessageDispatcher").messageMethodNamesOf(SvGlobals.get("TestMsgDoor"));
    check(JSON.stringify(names) === JSON.stringify(["open", "lock", "slam", "chime", "holdOpen"]), "a type's messages are its methods declared callableBy \"ai\": " + names.join(", "));
    const prompt = newRoomKit().room.dispatcher().protocolsPrompt();
    check(/Targets of type "TestMsgDoor"/.test(prompt) && /"lock" — Locks the door with a key. \[args: \{ key \(string\): The key's name., turns\? \(integer\)/.test(prompt) && !/knock/.test(prompt), "the prompt lists each exposed type's messages, with their args (an optional one marked ?)");
}

async function checkMessageRefusals () {
    console.log("\nRefused messages say what was wrong");
    const noTarget = await sendOne("door9", "open");
    check(/"status": "failure"/.test(noTarget) && /invalid 'target'; got \\"door9\\"/.test(noTarget) && /under your root/.test(noTarget), "no such target: names the jsonId sent, and where ids come from");

    const notMessage = await sendOne("door1", "knock");
    check(/invalid 'message.method'; got \\"knock\\"; legal: open, lock, slam, chime, holdOpen/.test(notMessage), "not a message: names the method and lists the type's messages");
    check(/Targets of type \\"TestMsgDoor\\"/.test(notMessage), "…with each message's args (in its extraMessage)");

    const otherType = await sendOne("door1", "unlock", { code: 1 });
    check(/'unlock' is a message of TestMsgChest; TestMsgDoor 'door1' is a TestMsgDoor, so check the target/.test(otherType), "another type's message: says which type has it");

    const badArgs = await sendOne("door1", "lock", { key: 7 });
    check(/invalid 'message.args'/.test(badArgs) && /must be string/.test(badArgs), "args that do not fit: says how");
    check(/The parameters of TestMsgDoor.lock/.test(badArgs), "…and carries the method's parameters' schema");

    const missing = await sendOne("door1", "lock", { turns: 2 });
    check(/invalid 'message.args'/.test(missing) && /must have required property 'key'/.test(missing), "a required arg left out: names it");
    const optionalLeftOut = await sendOne("door1", "lock", { key: "brass" });
    check(/"lockedWith": "brass"/.test(optionalLeftOut) && /"turns": 1/.test(optionalLeftOut), "…an optional one may be left out");
    check(/invalid 'message.args'/.test(await sendOne("chest1", "unlock")), "…and no args at all is refused when one is required");

    const misspelled = await sendOne("door1", "lock", { key: "brass", turnz: 2 });
    check(/invalid 'message.args'; got \\"turnz\\"; legal: key, turns\?/.test(misspelled) && /'turnz' is not a parameter of TestMsgDoor.lock/.test(misspelled), "an arg the method does not declare: names it, and lists the declared ones");
    check(/The parameters of TestMsgDoor.lock/.test(misspelled), "…with the parameters' schema");
    check(/takes no args/.test(await sendOne("door1", "open", { force: true })), "…and args to a method that takes none are refused");
    check(/"opened": true/.test(await sendOne("door1", "open", {})), "…while empty args are fine");

    check(/"copied"/.test(await sendOne("chest1", "copyLook", { look: { color: "red" } })), "a class-typed arg is an object, described by value (no jsonId needed)");
    check(/invalid 'message.args'/.test(await sendOne("chest1", "copyLook", { look: "red" })), "…and one that is not an object is refused");

    const thrown = await sendOne("door1", "slam");
    check(/TestMsgDoor 'door1' refused slam: the hinges are rusted/.test(thrown), "a method that throws: names the object and the method");
}

async function checkMessageOptions () {
    console.log("\nA message's own options apply to its call");
    const { kit, conversation, room } = newRoomKit();
    read(kit, message("call_1", "door1", "chime"));
    await settle();
    check(room.door().ran().includes("chime"), "a message declared stream timing runs as soon as it is read");
    read(kit, message("call_2", "door1", "open"));
    await settle();
    check(!room.door().ran().includes("open"), "…one that declared none waits for the reply, as its verb does");
    await finishReply(kit);
    const content = lastSent(conversation);
    check(!/call_1/.test(content), "a message declared silent sends nothing back");
    check(/call_2/.test(content) && /"opened": true/.test(content), "…one that declared nothing is sent back, as its verb is (though a method's default is silent)");

    const held = newRoomKit();
    read(held.kit, message("call_1", "door1", "holdOpen"));
    await finishReply(held.kit);
    const call = held.kit.toolCalls().subnodes().last();
    check(call.isExternallyCompletedTool() && call.isBlockingTool(), "a message declared externally completed is, and blocks as its verb does");
    check(held.conversation.sent.length === 0, "…so nothing is sent while it is held");
    held.room.door().heldCall().setCallResult({ released: true });
    await settle();
    check(/"released": true/.test(lastSent(held.conversation)), "…until a player settles it");
}

(async () => {
    await boot();
    defineTarget();
    defineMessageTargets();
    keepErrorReports();
    await checkTimings();
    await checkSilence();
    await checkFailures();
    await checkReusedCallId();
    await checkHeldCall();
    await checkErrorLoopGuard();
    await checkMirror();
    await checkAnswers();
    await checkParameters();
    await checkMessages();
    await checkMessageRefusals();
    await checkMessageOptions();
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed ? 1 : 0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
