#!/usr/bin/env node

"use strict";

/**
 * Headless test: ephemeral request content (Plans/Cache-Safe Standing View).
 *
 * Never-stored per-request dicts (standing-view trailer, filing reminders)
 * are marked isEphemeral: true. Invariants under test, across ALL adapters —
 * these live here rather than in TestAnthropicCacheControl because the strip
 * is adapter-agnostic and the one adapter that inherits the base no-op prep
 * (OpenAI) is exactly the case an Anthropic-focused file would forget:
 *
 * - SvAiService.appendEphemeralUserContent shapes:
 *     alternating providers (Anthropic/Gemini/DeepSeek): user → spacer + user-trailer
 *     non-alternating providers (OpenAI/xAI/Groq):       user → user-trailer
 *     repeat appends concatenate into ONE trailing ephemeral user dict
 * - The Anthropic merge loop never folds an ephemeral dict into a stored
 *   neighbor (that fold changed stored bytes between requests — a cache
 *   prefix bust); ephemeral may merge with ephemeral.
 * - applyPromptCaching puts markers on STORED messages only: the last stored
 *   message (the prefix the next request re-sends) and stored-6-back — never
 *   the trailer, whose bytes differ every request (a write that can never be
 *   read back).
 * - SvAiRequest.stripLocalMessageFields removes every isEphemeral (and stablePrefixLength) key before the
 *   bytes go out (providers reject unknown fields on message objects).
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js
 *   node tests/headless/TestEphemeralRequestContent.js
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
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");

    const SvBootLoader = SvGlobals.get("SvBootLoader");
    SvBootLoader._bootPath = "source/boot";
    await SvBootLoader.asyncRun();
}

function testAppendShapes () {
    console.log("\nappendEphemeralUserContent shapes per provider");
    const anthropic = SvGlobals.get("SvAnthropicService").shared();
    const xai = SvGlobals.get("SvXaiService").shared();
    const openai = SvGlobals.get("SvOpenAiService").shared();

    // Anthropic combines consecutive same-role turns, so it needs no spacer —
    // and must not get one: an assistant "<no-op>" between the player's
    // message and the trailer reads as the model's OWN empty reply (an Opus
    // GM apologized for it at the top of every answer, prod 2026-10-06).
    check(anthropic.requiresAlternatingRoles() === false, "Anthropic combines consecutive turns (no spacer)");
    // Gemini folds an ephemeral user trailer onto the preceding user turn's
    // parts array in prepareToSendRequest, so it needs no spacer either — an
    // ephemeral model "<no-op>" spacer moves Gemini 4's implicit cache
    // checkpoint off the last real model turn and busts history caching.
    const gemini = SvGlobals.get("SvGeminiService").shared();
    check(gemini.requiresAlternatingRoles() === false, "Gemini folds ephemeral trailers into parts (no spacer)");
    // DeepSeek's merge loop is commented out in its adapter — it inherits the
    // base no-op prep and tolerates consecutive same-role messages.
    check(SvGlobals.get("SvDeepSeekService").shared().requiresAlternatingRoles() === false, "DeepSeek (merge commented out) inherits the non-alternating default");
    check(xai.requiresAlternatingRoles() === false, "xAI inherits the non-alternating default");
    check(openai.requiresAlternatingRoles() === false, "OpenAI (base no-op prep) inherits the non-alternating default");

    // Anthropic, last stored role is user → the trailer follows it directly.
    const m0 = [
        { role: "user", content: "stored player text" }
    ];
    anthropic.appendEphemeralUserContent(m0, "<standing-view>live A</standing-view>");
    check(m0.length === 2 && m0[1].role === anthropic.userRoleName() && m0[1].isEphemeral === true,
        "Anthropic-shaped: user, user-trailer — no assistant spacer for the model to read as its reply");

    // Gemini, last stored role is user → ephemeral user trailer directly (no spacer);
    // repeat appends concatenate into one trailing ephemeral user dict.
    const m1 = [
        { role: "user", content: "stored player text" }
    ];
    gemini.appendEphemeralUserContent(m1, "<standing-view>live A</standing-view>");
    check(m1.length === 2 && m1[1].role === gemini.userRoleName() && m1[1].isEphemeral === true,
        "Gemini-shaped: user, user-trailer — no model <no-op> spacer");
    check(m1[0].content === "stored player text", "stored user bytes untouched");

    // Second append concatenates — exactly one trailing user dict.
    gemini.appendEphemeralUserContent(m1, "<system-reminder>file episodes</system-reminder>");
    check(m1.length === 2, "reminder + trailer share ONE trailing ephemeral user");
    check(m1[1].content.includes("live A") && m1[1].content.includes("file episodes"), "trailing user carries both");

    // Base SvAiService spacer path for any provider that opts into requiresAlternatingRoles() === true.
    const alternating = SvGlobals.get("SvOpenAiService").clone();
    alternating.requiresAlternatingRoles = () => true;
    const mAlt = [
        { role: "user", content: "stored player text" }
    ];
    alternating.appendEphemeralUserContent(mAlt, "<standing-view>live alt</standing-view>");
    check(mAlt.length === 3, "alternating provider: user, spacer, user-trailer");
    check(mAlt[1].role === alternating.assistantRoleName() && mAlt[1].isEphemeral === true && mAlt[1].content.length > 0,
        "spacer is a non-empty ephemeral assistant note");
    check(mAlt[2].role === alternating.userRoleName() && mAlt[2].isEphemeral === true, "trailer is an ephemeral user");
    alternating.appendEphemeralUserContent(mAlt, "<system-reminder>file episodes</system-reminder>");
    check(mAlt.length === 3 && mAlt[2].content.includes("live alt") && mAlt[2].content.includes("file episodes"),
        "alternating provider: second append concatenates into the single trailing user");

    // Alternating provider, last stored role is assistant → no spacer needed.
    const m2 = [
        { role: "user", content: "q" },
        { role: "assistant", content: "a" }
    ];
    anthropic.appendEphemeralUserContent(m2, "<standing-view>live B</standing-view>");
    check(m2.length === 3 && m2[2].isEphemeral === true && m2[2].role === anthropic.userRoleName(),
        "after a stored assistant, the trailer appends directly (no spacer)");

    // Non-alternating provider → plain user trailer, no spacer.
    const m3 = [
        { role: "user", content: "stored player text" }
    ];
    xai.appendEphemeralUserContent(m3, "<standing-view>live C</standing-view>");
    check(m3.length === 2 && m3[1].isEphemeral === true, "xAI-shaped: user, user-trailer (no spacer)");
}

function testAnthropicMergeIsolation () {
    console.log("\nAnthropic merge: ephemeral never folds into stored");
    const service = SvGlobals.get("SvAnthropicService").shared();
    const makeRequest = (messages) => {
        const req = {
            _body: { messages },
            bodyJson () { return this._body; },
            setBodyJson (b) { this._body = b; return this; }
        };
        return req;
    };

    // A raw ephemeral user directly after a stored user (helper bypassed —
    // the guard must still hold): no fold into the stored message.
    const req1 = makeRequest([
        { role: "system", content: "sys" },
        { role: "user", content: "stored player text" },
        { role: "user", content: "<standing-view>live</standing-view>", isEphemeral: true }
    ]);
    service.prepareToSendRequest(req1);
    const out1 = req1.bodyJson().messages;
    const storedUser1 = out1.find(m => typeof m.content === "string"
        ? m.content.includes("stored player text")
        : m.content.some(b => b.text && b.text.includes("stored player text")));
    const storedText1 = typeof storedUser1.content === "string" ? storedUser1.content : storedUser1.content.map(b => b.text).join("");
    check(!storedText1.includes("<standing-view>"), "stored user did NOT absorb the ephemeral trailer");

    // Ephemeral + ephemeral same-role: allowed to merge (one trailing user).
    const req2 = makeRequest([
        { role: "system", content: "sys" },
        { role: "user", content: "stored player text" },
        { role: "assistant", content: "(context notes follow)", isEphemeral: true },
        { role: "user", content: "<standing-view>live</standing-view>", isEphemeral: true },
        { role: "user", content: "<system-reminder>file</system-reminder>", isEphemeral: true }
    ]);
    service.prepareToSendRequest(req2);
    const out2 = req2.bodyJson().messages;
    const trailingEphemeralUsers = out2.filter(m => m.isEphemeral === true && m.role === service.userRoleName());
    check(trailingEphemeralUsers.length === 1, "ephemeral-with-ephemeral merged into one trailing user");
    const trailText = typeof trailingEphemeralUsers[0].content === "string"
        ? trailingEphemeralUsers[0].content
        : trailingEphemeralUsers[0].content.map(b => b.text).join("");
    check(trailText.includes("<standing-view>") && trailText.includes("<system-reminder>"),
        "merged trailer carries both ephemeral contents");
}

function testMarkerPlacement () {
    console.log("\napplyPromptCaching: markers on stored messages only");
    const service = SvGlobals.get("SvAnthropicService").shared();

    const stored = [];
    for (let i = 0; i < 10; i++) {
        stored.push({ role: (i % 2 === 0) ? "user" : "assistant", content: "message " + i });
    }
    const body = {
        system: "sys",
        messages: stored.concat([
            { role: "assistant", content: "(context notes follow)", isEphemeral: true },
            { role: "user", content: "<standing-view>live render, differs every request</standing-view>", isEphemeral: true }
        ])
    };
    service.applyPromptCaching(body);

    const messages = body.messages;
    const trailer = messages[messages.length - 1];
    const spacer = messages[messages.length - 2];
    check(typeof trailer.content === "string", "trailer carries no cache marker (bytes differ every request)");
    check(typeof spacer.content === "string", "spacer carries no cache marker");

    const lastStored = messages[stored.length - 1];
    check(Array.isArray(lastStored.content) && lastStored.content[lastStored.content.length - 1].cache_control,
        "final marker sits on the LAST STORED message (the prefix the next request re-sends)");
    const anchor = messages[stored.length - 6];
    check(Array.isArray(anchor.content) && anchor.content[anchor.content.length - 1].cache_control,
        "lookback anchor computed over stored messages (stored-6-back), not messages.length-6");
}

function testStripLocalMessageFields () {
    console.log("\nSvAiRequest.stripLocalMessageFields: nothing custom goes out on the wire");
    const SvAiRequest = SvGlobals.get("SvAiRequest");
    const req = SvAiRequest.clone();
    req.setBodyJson({
        messages: [
            { role: "system", content: "RULESWORLD", stablePrefixLength: 5 },
            { role: "user", content: "stored" },
            { role: "assistant", content: "(context notes follow)", isEphemeral: true },
            { role: "user", content: "<standing-view>live</standing-view>", isEphemeral: true }
        ]
    });
    req.stripLocalMessageFields();
    const hasFlag = JSON.stringify(req.bodyJson()).includes("isEphemeral");
    check(!hasFlag, "outbound body JSON contains no isEphemeral key anywhere");
    check(!JSON.stringify(req.bodyJson()).includes("stablePrefixLength"), "…nor stablePrefixLength");
    check(req.bodyJson().messages.length === 4, "messages themselves are untouched (flag removal only)");
}

function testGeminiEphemeralPartsMerge () {
    console.log("\nGemini prepareToSendRequest: ephemeral trailer folds into parts, preserving last model checkpoint");
    const gemini = SvGlobals.get("SvGeminiService").shared();
    const prepare = (messages) => {
        const req = SvGlobals.get("SvGeminiRequest").clone();
        req.setBodyJson({ messages });
        gemini.prepareToSendRequest(req);
        return req.bodyJson();
    };

    // Two consecutive turns: R1 ends at user turn [U1, VIEW1]; R2 extends with M1, [U2, VIEW2].
    const m1 = [
        { role: "system", content: "SYS" },
        { role: "model", content: "M0" },
        { role: "user", content: "U1" }
    ];
    gemini.appendEphemeralUserContent(m1, "<standing-view>V1</standing-view>");
    const body1 = prepare(m1);

    const m2 = [
        { role: "system", content: "SYS" },
        { role: "model", content: "M0" },
        { role: "user", content: "U1" },
        { role: "model", content: "M1" },
        { role: "user", content: "U2" }
    ];
    gemini.appendEphemeralUserContent(m2, "<standing-view>V2</standing-view>");
    const body2 = prepare(m2);

    check(body1.contents.length === 3, "R1 has 3 contents: kickoff, M0, and combined [U1, V1] (no <no-op> spacer)");
    check(body1.contents.every(c => c.parts.every(p => p.text !== "<no-op></no-op>")),
        "R1 contains no synthetic <no-op></no-op> model turn");
    check(
        body1.contents[2].role === "user" && body1.contents[2].parts.length === 2 &&
        body1.contents[2].parts[0].text === "U1" && body1.contents[2].parts[1].text === "<standing-view>V1</standing-view>",
        "R1 folds ephemeral trailer as a second part on the final user turn"
    );
    check(JSON.stringify(body1.contents.slice(0, 2)) === JSON.stringify(body2.contents.slice(0, 2)),
        "R2 matches R1 byte-for-byte through the last model turn (M0) — Gemini's turn-boundary cache checkpoint");
    check(body2.contents[2].role === "user" && body2.contents[2].parts.length === 1 && body2.contents[2].parts[0].text === "U1",
        "R2 keeps stored U1 clean (without V1)");
    check(!JSON.stringify(body1).includes("isEphemeral"), "Gemini wire body carries no isEphemeral field");

    // Vision parts array on the stored user message must not be mutated when folding the trailer.
    const visionParts = [{ text: "look at this" }, { inline_data: { mime_type: "image/png", data: "AAAA" } }];
    const mVision = [
        { role: "system", content: "SYS" },
        { role: "model", content: "M0" },
        { role: "user", content: visionParts }
    ];
    gemini.appendEphemeralUserContent(mVision, "<standing-view>V</standing-view>");
    const bodyVision = prepare(mVision);
    check(visionParts.length === 2, "folding trailer does not mutate stored vision content array");
    check(bodyVision.contents[2].parts.length === 3 && bodyVision.contents[2].parts[2].text === "<standing-view>V</standing-view>",
        "vision user turn receives trailer as third part");

    // Trailer immediately after a stored model turn becomes its own user turn.
    const mAfterModel = [
        { role: "system", content: "SYS" },
        { role: "model", content: "M0" }
    ];
    gemini.appendEphemeralUserContent(mAfterModel, "<standing-view>V</standing-view>");
    const bodyAfterModel = prepare(mAfterModel);
    check(
        bodyAfterModel.contents.length === 3 && bodyAfterModel.contents[2].role === "user" &&
        bodyAfterModel.contents[2].parts[0].text === "<standing-view>V</standing-view>",
        "after a stored model turn, trailer is its own user turn"
    );
}

(async () => {
    await boot();
    testAppendShapes();
    testAnthropicMergeIsolation();
    testMarkerPlacement();
    testStripLocalMessageFields();
    testGeminiEphemeralPartsMerge();
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
    console.error("Test run failed to boot:", e);
    process.exit(1);
});
