#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvScrollTrace, the chat scroll's field recorder. Off, it
 * records nothing; on, it keeps a ring buffer and hands each batch only the
 * events not yet sent, counting those the buffer dropped before they went.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestScrollTrace.js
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

(async () => {
    await boot();
    const Trace = SvGlobals.get("SvScrollTrace");
    check(!!Trace, "SvScrollTrace loaded");
    const t = Trace.clone();
    t.record("write", { from: 0, to: 10 });
    check(t.events().length === 0, "off: nothing is recorded");
    t.enable();
    check(!t.isEnabled(), "in Node (a table host: no window, no document) it will not turn on");
    t.setAllowsHeadless(true); // the rest tests the buffer
    t.enable();
    check(t.isEnabled() && t.events().length === 1 && t.events()[0].k === "trace", "on: it notes that it started");
    t.maxEvents = () => 5;
    t.maxBatchEvents = () => 3;
    for (let i = 0; i < 4; i++) {
        t.record("write", { n: i });
    }
    const sent = [];
    t.batchJson = (batch, skipped) => { sent.push({ batch, skipped }); return {}; };
    t.flush(false);
    check(sent[0].batch.length === 3 && sent[0].batch[0].k === "trace" && sent[0].skipped === 0, "a batch carries the oldest unsent events, at most maxBatchEvents");
    t.flush(false);
    check(sent[1].batch.map((e) => e.n).join() === "2,3", "the next batch carries the rest");
    t.flush(false);
    check(sent.length === 2, "nothing new: no batch");
    for (let i = 4; i < 12; i++) {
        t.record("write", { n: i });
    }
    t.flush(false);
    check(sent[2].skipped === 3 && sent[2].batch.map((e) => e.n).join() === "7,8,9", "events the ring buffer dropped before they went are counted, not resent");
    check(t.callerSummary() !== null, "while on, the caller is summarized");
    t.setContextResolver((node) => node.contextKey);
    t.noteLanding({ svType: () => "SvConversation", contextKey: "f7ffavDpJ8c6FcDOa77uLA" });
    check(t.currentContextId() === "f7ffavDpJ8c6FcDOa77uLA" && t.events().slice(-1)[0].context === "f7ffavDpJ8c6FcDOa77uLA", "the context follows what the view landed on, through the app's resolver");

    const json = Trace.prototype.batchJson.call(t, [{ t: 1, k: "write" }], 0); // (an earlier check replaced t.batchJson)
    check(json.contextId === t.currentContextId() && /^[a-z0-9]{1,8}$/.test(json.traceId) && !("sessionId" in json), "a batch carries the generic contextId and this page's traceId (" + json.traceId + ")");
    const leaving = Trace.clone(); // the singleton: restore its real limits
    leaving.maxEvents = () => 4000;
    leaving.maxBatchEvents = () => 400;
    for (let i = 0; i < 300; i++) {
        leaving.record("write", { pad: "x".repeat(300), n: i });
    }
    const bodies = [];
    leaving.batchJson = function (batch, skipped) {
        const b = { contextId: null, traceId: "t", seq: 1, events: batch, skipped };
        bodies.push(JSON.stringify(b).length);
        return b;
    };
    leaving.flush(true);
    check(bodies[bodies.length - 1] <= leaving.maxKeepaliveBytes() && leaving.unsentEvents().length > 0, "a keepalive batch (the page leaving) stays under 64 KB (" + bodies[bodies.length - 1] + " bytes); the rest stays unsent");

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
