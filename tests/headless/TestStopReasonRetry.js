#!/usr/bin/env node

"use strict";

/**
 * Headless test: a provider's retriable stop reasons are retried, and its
 * content refusals are not.
 *
 * A stop reason arrives on an HTTP 200 and becomes an error only in
 * SvAiRequest.stopError(). isOutageError() matches retriableStopReasons()
 * against that error's name, but the error was a plain, unnamed Error, so no
 * stop reason ever matched: Gemini's MALFORMED_RESPONSE and OTHER, though
 * listed, were never retried. MALFORMED_FUNCTION_CALL, which Gemini 4
 * Hydrogen gave on 3 of 43 GM turns in one session (2026-12-08), was not even
 * listed. Each ended the turn with "The reply could not be finished".
 *
 * Also: an abnormal Gemini finish logs its finishMessage and parts, so the
 * logs say what the model tried to send.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestStopReasonRetry.js
 */

const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

let pass = 0, fail = 0;
const check = (c, m) => {
    if (c) {
        pass++;
        console.log("  \x1b[32m✓\x1b[0m " + m);
    } else {
        fail++;
        console.log("  \x1b[31m✗\x1b[0m " + m);
    }
};

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

function stoppedRequest (className, reason) {
    const request = SvGlobals.get(className).clone();
    request.setStopReason(reason);
    request.setError(request.stopError());
    return request;
}

function captureWarnings (fn) {
    const lines = [];
    const original = console.warn;
    console.warn = (...args) => lines.push(args.join(" "));
    try {
        fn();
    } finally {
        console.warn = original;
    }
    return lines.join("\n");
}

function checkRetried (className, reason) {
    const request = stoppedRequest(className, reason);
    check(request.error().name === reason, className + " " + reason + ": the stop error is named after it");
    check(request.isRecoverableError(), className + " " + reason + ": retried");
}

function checkNotRetried (className, reason) {
    const request = stoppedRequest(className, reason);
    check(!request.isRecoverableError(), className + " " + reason + ": not retried");
}

function checkNotRetriedAfterStreamedText (className, reason) {
    const request = SvGlobals.get(className).clone();
    request.onNewContent("The door creaks open. <tool-call>");
    request.setStopReason(reason);
    request.setError(request.stopError());
    check(!request.isRecoverableError(), className + " " + reason + " after streamed text: not retried (its tool calls and narration would repeat)");
}

function checkAbnormalFinishLogged () {
    const request = SvGlobals.get("SvGeminiRequest").clone();
    const call = "call:default_api.lens{jsonId:" + "x".repeat(6000) + "}";
    const chunk = { candidates: [{
        finishReason: "MALFORMED_FUNCTION_CALL",
        finishMessage: "Malformed function call: " + call,
        content: { parts: [{ functionCall: { name: "lens", args: { jsonId: "x".repeat(6000) } } }] }
    }] };
    const logged = captureWarnings(() => request.onStreamJsonChunk(chunk));
    check(request.stopReason() === "MALFORMED_FUNCTION_CALL", "the finish reason becomes the stop reason");
    check(logged.includes("candidate.finishMessage: \"Malformed function call: call:default_api.lens"), "the finishMessage is logged");
    check(logged.includes("candidate.content.parts: [{\"functionCall\":{\"name\":\"lens\""), "the candidate's parts are logged");
    check(logged.length < 6000 + 4000 + 1000, "the parts are cut short (" + logged.length + " characters logged)");
}

async function main () {
    await boot();

    console.log("Gemini: every retriable stop reason is retried");
    SvGlobals.get("SvGeminiRequest").clone().retriableStopReasons().forEach(reason => checkRetried("SvGeminiRequest", reason));
    check(SvGlobals.get("SvGeminiRequest").clone().retriableStopReasons().has("MALFORMED_FUNCTION_CALL"), "MALFORMED_FUNCTION_CALL is among them");

    console.log("Gemini: content decisions are not retried");
    ["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY"].forEach(reason => checkNotRetried("SvGeminiRequest", reason));

    console.log("Anthropic: its overload stop reasons are retried, refusals and tool use are not");
    SvGlobals.get("SvAnthropicRequest").clone().retriableStopReasons().forEach(reason => checkRetried("SvAnthropicRequest", reason));
    ["refusal", "tool_use"].forEach(reason => checkNotRetried("SvAnthropicRequest", reason));

    console.log("OpenAI: no retriable stop reasons, so none retried");
    ["length", "content_filter"].forEach(reason => checkNotRetried("SvOpenAiRequest", reason));

    console.log("A stop after visible text is not retried");
    SvGlobals.get("SvGeminiRequest").clone().retriableStopReasons().forEach(reason => checkNotRetriedAfterStreamedText("SvGeminiRequest", reason));
    checkNotRetriedAfterStreamedText("SvAnthropicRequest", "overloaded_error");

    console.log("An abnormal Gemini finish logs what the model tried to send");
    checkAbnormalFinishLogged();

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail ? 1 : 0);
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
