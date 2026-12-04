#!/usr/bin/env node

"use strict";

/**
 * Headless test: the anchored ephemeral block (SvAnchoredEphemeralBlock,
 * SvAiConversation.placeAnchoredEphemeralBlock) through EVERY service adapter.
 *
 * The rule: a never-stored block (an app's standing view) stays where it was
 * last placed until its bytes change; when they change, the old one goes and
 * a fresh one is placed after the newest stored message. One block, always
 * current. The volatile tail (callId note, reminders) is always last.
 *
 * The invariant this guards (the bug it would have caught: on Gemini the
 * history never cached, because the view was rebuilt at the end of every
 * request): for two consecutive requests with the block's text unchanged,
 * request N+1's body starts with request N's, through the anchored block.
 *
 * Every SvAiService subclass is iterated, so a new adapter is covered the
 * day it is added. Fixture: AnchoredEphemeralFixture.js.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js
 *   node tests/headless/TestAnchoredEphemeralBlock.js
 */

const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

const fixture = require("./AnchoredEphemeralFixture.js");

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

const VIEW_A = "<standing-view>VIEW-A hp 12</standing-view>";
const VIEW_B = "<standing-view>VIEW-B hp 7</standing-view>";

function withView (conv, text) {
    conv.anchoredEphemeralText = () => text;
    return conv;
}

function cacheList (body) {
    return JSON.parse(fixture.cacheIdentityString(body));
}

function nonMessageParts (body) {
    const copy = JSON.parse(JSON.stringify(body));
    delete copy.messages;
    delete copy.contents;
    return JSON.stringify(copy);
}

function indexOfText (body, text) {
    return fixture.requestTexts(body).findIndex(m => m.text.includes(text));
}

function countOf (body, text) {
    return JSON.stringify(body).split(text).length - 1;
}

/** Request N+1 starts with request N through the block (as the cache sees bytes). */
function startsWithThroughBlock (bodyN, bodyN1, text) {
    const k = indexOfText(bodyN, text);
    const listN = cacheList(bodyN);
    const listN1 = cacheList(bodyN1);
    return k !== -1
        && nonMessageParts(bodyN) === nonMessageParts(bodyN1)
        && JSON.stringify(listN.slice(0, k + 1)) === JSON.stringify(listN1.slice(0, k + 1));
}

function rolesAlternate (body) {
    const roles = fixture.requestTexts(body).map(m => m.role);
    return roles.every((role, i) => i === 0 || role !== roles[i - 1]);
}

// --- 1. the invariant, every adapter -----------------------------------------

function testPrefixInvariant (service) {
    const name = service.svType();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(conv);
    const n = fixture.sendRequest(conv, service);
    fixture.addGmReplyAndToolResult(conv);
    const n1 = fixture.sendRequest(conv, service);
    check(startsWithThroughBlock(n, n1, VIEW_A), name + ": N+1 starts with N through the anchored block (view unchanged)");
    check(countOf(n1, "VIEW-A") === 1, name + ": N+1 carries the view exactly once");
    const texts = fixture.requestTexts(n1);
    check(texts[texts.length - 1].text.includes("Next free callId: call_2"), name + ": the volatile tail is last, with the fresh callId");
    check(!texts[indexOfText(n1, VIEW_A)].text.includes("callId"), name + ": nothing volatile is merged into the anchored block");

    fixture.addPlayerTurn(conv, "I step through.");
    const n2 = fixture.sendRequest(conv, service);
    check(startsWithThroughBlock(n1, n2, VIEW_A), name + ": and N+2 (the next player turn) still starts with N+1 through the block");
}

// --- 2. view changed: exactly one, at the end --------------------------------

function testViewChanged (service) {
    const name = service.svType();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(conv);
    fixture.sendRequest(conv, service);
    fixture.addGmReplyAndToolResult(conv);
    withView(conv, VIEW_B);
    const n1 = fixture.sendRequest(conv, service);
    const viewIndex = indexOfText(n1, VIEW_B);
    const resultIndex = indexOfText(n1, "\"total\": 14");
    check(countOf(n1, "VIEW-A") === 0 && countOf(n1, "VIEW-B") === 1, name + ": changed view → the old one is gone, the new one appears once");
    check(viewIndex > resultIndex && viewIndex < fixture.requestTexts(n1).length - 1, name + ": …after the newest stored message, before the tail");
}

// --- 3. anchor message gone ---------------------------------------------------

function testAnchorGone (service) {
    const name = service.svType();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    const player = fixture.addPlayerTurn(conv);
    fixture.sendRequest(conv, service);
    fixture.addGmReplyAndToolResult(conv);
    conv.removeSubnode(player); // the history was rewritten under the anchor
    let n1 = null;
    try {
        n1 = fixture.sendRequest(conv, service);
    } catch (e) {
        check(false, name + ": composing without the anchor message threw: " + e.message);
        return;
    }
    const viewIndex = indexOfText(n1, VIEW_A);
    check(countOf(n1, "VIEW-A") === 1 && viewIndex > indexOfText(n1, "\"total\": 14"), name + ": anchor message gone → the view is placed at the end, once");
}

// --- 4. alternating roles -----------------------------------------------------

function testAlternation (service) {
    const name = service.svType();
    if (!service.requiresAlternatingRoles()) {
        return; // consecutive same-role messages are legal on this provider
    }
    const userAnchored = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(userAnchored);
    const a = fixture.sendRequest(userAnchored, service);
    fixture.addGmReplyAndToolResult(userAnchored);
    const b = fixture.sendRequest(userAnchored, service);
    check(rolesAlternate(a) && rolesAlternate(b), name + ": roles alternate with a user-role anchor, at the end and mid-history");

    const modelAnchored = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(modelAnchored);
    fixture.addMessage(modelAnchored, "assistant", "The door creaks.");
    const c = fixture.sendRequest(modelAnchored, service);
    fixture.addPlayerTurn(modelAnchored, "I wait.");
    const d = fixture.sendRequest(modelAnchored, service);
    check(rolesAlternate(c) && rolesAlternate(d), name + ": roles alternate with a model-role anchor, at the end and mid-history");
    check(startsWithThroughBlock(c, d, VIEW_A), name + ": a model-role anchor keeps the prefix too");
}

// --- the opening request: the block anchors after the system message ----------

function testOpeningRequest (service) {
    const name = service.svType();
    const alternates = service.requiresAlternatingRoles();
    const conv = withView(fixture.newConversation(service, false), VIEW_A);
    const n = fixture.sendRequest(conv, service);
    check(indexOfText(n, VIEW_A) !== -1 && (!alternates || rolesAlternate(n)),
        name + ": opening request (system message only): the view is there" + (alternates ? " and roles alternate after prepare" : ""));
    fixture.addMessage(conv, "assistant", "Welcome, Ann.");
    fixture.addPlayerTurn(conv);
    const n1 = fixture.sendRequest(conv, service);
    check(startsWithThroughBlock(n, n1, VIEW_A) && (!alternates || rolesAlternate(n1)),
        name + ": the next request keeps the prefix through the view" + (alternates ? ", roles still alternating" : ""));
}

// --- composing is side-effect-free; only an accepted send commits -------------

function testComposeIsPure (service) {
    const name = service.svType();
    const control = withView(fixture.newConversation(service), VIEW_A);
    const probed = withView(fixture.newConversation(service), VIEW_A);
    const compose = (conv) => {
        for (let i = 0; i < 3; i++) {
            fixture.composedDicts(conv);
            conv.jsonHistoryString();
        }
    };
    [control, probed].forEach(conv => fixture.addPlayerTurn(conv));
    compose(probed);
    check(probed.anchoredEphemeralBlock() === null, name + ": composing (jsonHistory, jsonHistoryString) any number of times commits nothing");
    const first = [control, probed].map(conv => JSON.stringify(fixture.sendRequest(conv, service)));
    const committed = probed.anchoredEphemeralBlock();
    [control, probed].forEach(conv => fixture.addGmReplyAndToolResult(conv));
    compose(probed);
    check(probed.anchoredEphemeralBlock() === committed && committed.isCarriedBy(probed.chatModel()), name + ": …nor changes the accepted block or its settled state");
    const second = [control, probed].map(conv => JSON.stringify(fixture.sendRequest(conv, service)));
    check(first[0] === first[1] && second[0] === second[1], name + ": …nor the bytes of the next real requests");
}

function testFailedSendDoesNotSettle () {
    console.log("\nOnly a request the provider accepted settles the block");
    const service = SvGlobals.get("SvAnthropicService").shared();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(conv);
    fixture.sendRequest(conv, service, false); // sent, never answered
    check(conv.anchoredEphemeralBlock() === null, "a failed send commits nothing");
    fixture.addGmReplyAndToolResult(conv);
    const next = fixture.preparedBody(conv, service);
    check(indexOfText(next, VIEW_A) > indexOfText(next, "\"total\": 14") && !markedTexts(next).includes(VIEW_A),
        "…so the next request places the view fresh, at the end, unmarked");
}

function testTwoSendsSettle () {
    console.log("\nTwo accepted sends with the view unchanged");
    const service = SvGlobals.get("SvAnthropicService").shared();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(conv);
    const first = fixture.sendRequest(conv, service);
    const second = fixture.sendRequest(conv, service);
    check(startsWithThroughBlock(first, second, VIEW_A), "the second starts with the first through the block");
    check(!markedTexts(first).includes(VIEW_A) && markedTexts(second).includes(VIEW_A), "the block is fresh on the first, settled (and marked) on the second");
}

function testModelChangeResets () {
    console.log("\nA change of model (a failover) drops the anchor");
    const service = SvGlobals.get("SvAnthropicService").shared();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    const models = service.models().subnodes();
    conv.setChatModel(models[0]);
    fixture.addPlayerTurn(conv);
    fixture.sendRequest(conv, service); // accepted by the first model, then it fails mid-answer
    fixture.addGmReplyAndToolResult(conv);
    check(markedTexts(fixture.preparedBody(conv, service)).length === 1, "(same model: the block stays in place)");
    conv.setChatModel(models[1]); // asyncTryFailoverModel → conversation.setChatModel → asyncMakeRequest → newRequest
    const failover = fixture.preparedBody(conv, service);
    check(indexOfText(failover, VIEW_A) > indexOfText(failover, "\"total\": 14") && !markedTexts(failover).includes(VIEW_A),
        "the other model's request places the view fresh, at the end, unmarked");
    fixture.sendRequest(conv, service);
    check(conv.anchoredEphemeralBlock().isCarriedBy(models[1]), "…and once that model accepts it, the block is that model's");
}

function testNoToolDefinitions (service) {
    const name = service.svType();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    conv.assistantToolKit = () => null;
    fixture.addPlayerTurn(conv);
    const n = fixture.sendRequest(conv, service);
    fixture.addPlayerTurn(conv, "I wait.");
    const n1 = fixture.sendRequest(conv, service);
    check(countOf(n1, "VIEW-A") === 1 && startsWithThroughBlock(n, n1, VIEW_A), name + ": a conversation without tools still places the anchored block, and keeps it in place");
}

// --- 6. no standing view: byte-identical to before the change ------------------

function testNoViewUnchanged (service, baseline) {
    const name = service.svType();
    const expected = baseline[name];
    if (!expected) {
        check(false, name + ": no pre-change baseline captured (a new adapter: add it to fixtures/anchoredEphemeralBaseline.json)");
        return;
    }
    const conv = fixture.newConversation(service);
    fixture.addPlayerTurn(conv);
    const n = fixture.preparedBodyString(conv, service);
    fixture.addGmReplyAndToolResult(conv);
    const n1 = fixture.preparedBodyString(conv, service);
    check(n === expected.n && n1 === expected.n1, name + ": no view → request bodies byte-identical to the pre-change composition");
}

// --- 5. Anthropic marks --------------------------------------------------------

function markedTexts (body) {
    return body.messages
        .filter(m => Array.isArray(m.content) && m.content.some(part => part.cache_control))
        .map(m => fixture.requestTexts({ messages: [m] })[0].text);
}

function markCount (body) {
    return JSON.stringify(body).split("cache_control").length - 1;
}

function testAnthropicMarks (baseline) {
    console.log("\nAnthropic cache marks");
    const service = SvGlobals.get("SvAnthropicService").shared();
    const conv = withView(fixture.newConversation(service), VIEW_A);
    fixture.addPlayerTurn(conv);
    const fresh = fixture.sendRequest(conv, service);
    const before = markedTexts(JSON.parse(baseline.SvAnthropicService.n));
    check(JSON.stringify(markedTexts(fresh)) === JSON.stringify(before), "fresh block: marks exactly as before this change (" + before.length + " message mark)");

    const settled = fixture.sendRequest(conv, service); // the same request again: a provider accepted the block unchanged
    const settledTexts = markedTexts(settled);
    check(settledTexts.length === 1 && settledTexts[0] === VIEW_A, "settled block, last before the tail: the mark moves onto the block");

    fixture.addGmReplyAndToolResult(conv);
    const earlier = fixture.sendRequest(conv, service);
    const earlierTexts = markedTexts(earlier);
    check(earlierTexts.length === 1 && earlierTexts[0].includes("\"total\": 14"), "block earlier in history: the mark stays on the last stored message");

    [fresh, settled, earlier].forEach((body, i) => {
        const tail = body.messages[body.messages.length - 1];
        check(typeof tail.content === "string" && tail.content.includes("callId"), "request " + i + ": the tail is never marked");
        check(markCount(body) <= 4, "request " + i + ": at most 4 marks (" + markCount(body) + ")");
    });

    for (let i = 2; i < 7; i++) {
        fixture.addGmReplyAndToolResult(conv, i);
    }
    const long = fixture.preparedBody(conv, service);
    check(markCount(long) === 4, "long history: system (2) + newest + ~6 back = 4 marks");
}

// --- shared-layer helpers ------------------------------------------------------

function testServiceHelpers () {
    console.log("\nShared helpers");
    const gemini = SvGlobals.get("SvGeminiService").shared();
    const block = { role: "user", content: VIEW_A, isEphemeral: true, isAnchoredEphemeral: true, isSettledAnchor: false };
    const tail = { role: "user", content: "note", isEphemeral: true };
    check(!gemini.canMergeMessageDicts(block, tail) && !gemini.canMergeMessageDicts(tail, block), "an anchored block merges with nothing");
    check(gemini.canMergeMessageDicts(tail, { role: "user", content: "x", isEphemeral: true }), "tail pieces still merge with each other");
    const messages = [{ role: "user", content: "stored" }, block];
    gemini.appendEphemeralUserContent(messages, "tail");
    check(messages.length === 4 && messages[1].content === VIEW_A && messages[2].content === "<no-op></no-op>" && messages[3].content === "tail",
        "appending the tail after a block: a spacer, then a new tail dict (the block's bytes untouched)");

    const anthropic = SvGlobals.get("SvAnthropicService").shared();
    const stored = { role: "user", content: "stored" };
    const settledBlock = Object.assign({}, block, { isSettledAnchor: true });
    const boundaries = anthropic.stableCacheBoundaries([stored, block, tail]);
    check(boundaries.length === 1 && boundaries[0] === stored, "stableCacheBoundaries: a fresh block and the tail are not boundaries");
    check(anthropic.stableCacheBoundaries([stored, settledBlock, tail])[0] === settledBlock, "…a settled block is, newest first");

    const request = SvGlobals.get("SvAiRequest").clone();
    request.setBodyJson({ messages: [Object.assign({ localMessageId: "m1", stablePrefixLength: 3 }, stored), settledBlock, tail] });
    request.stripLocalMessageFields();
    const wire = JSON.stringify(request.bodyJson());
    check(!/isEphemeral|localMessageId|isAnchoredEphemeral|isSettledAnchor|anchorMessageId|stablePrefixLength/.test(wire), "stripLocalMessageFields removes every local field, the new ones included");
}

function testFallbackConversation () {
    console.log("\nNo service resolvable (generic shape)");
    const conv = withView(SvGlobals.get("SvAiConversation").clone(), VIEW_A);
    conv.service = () => null;
    const messages = [{ role: "user", content: "stored", localMessageId: "m1" }];
    conv.placeAnchoredEphemeralBlock(messages);
    conv.appendEphemeralUserContent(messages, "tail");
    check(messages.length === 3 && messages[1].content === VIEW_A && messages[2].content === "tail", "block after the stored message, the tail separate after it");
}

(async () => {
    await boot();
    const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "anchoredEphemeralBaseline.json"), "utf8"));
    const services = fixture.chatServices();
    check(services.length >= 6, "found " + services.length + " service adapters: " + services.map(s => s.svType()).join(", "));
    services.forEach((service) => {
        console.log("\n" + service.svType());
        testPrefixInvariant(service);
        testViewChanged(service);
        testAnchorGone(service);
        testAlternation(service);
        testOpeningRequest(service);
        testNoViewUnchanged(service, baseline);
        testComposeIsPure(service);
        testNoToolDefinitions(service);
    });
    testAnthropicMarks(baseline);
    testFailedSendDoesNotSettle();
    testTwoSendsSettle();
    testModelChangeResets();
    testServiceHelpers();
    testFallbackConversation();
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
    console.error("Test run failed:", e);
    process.exit(1);
});
