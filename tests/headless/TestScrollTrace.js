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
    // on a server (the table host): SvGlobals sets window = global, and there is
    // no innerWidth, document or location. Enabling must do nothing, and not throw.
    if (typeof window === "undefined") {
        globalThis.window = globalThis; // as SvGlobals does on the table host
    }
    check(typeof window !== "undefined" && typeof innerWidth === "undefined", "this Node process looks like the table host (window = global, no innerWidth)");
    const host = Trace.clone();
    let threw = null;
    try {
        host.enable();
        host.enableIfAskedByUrl();
        host.record("write", { from: 0, to: 10 });
        host.flush(true);
    } catch (e) {
        threw = e;
    }
    check(threw === null, "in Node, enable(), enableIfAskedByUrl(), record() and flush() do not throw" + (threw ? ": " + threw.message : ""));
    check(!host.isEnabled() && host.events().length === 0, "in Node it stays off and records nothing");
    check(Trace.shared().enable().isEnabled() === false, "the shared recorder, enabled at app boot (as UoApp does on a development build), stays off in Node");

    // the recorder itself, as in a browser
    const t = Trace.clone();
    t.canRecordHere = () => true;
    t.startFlushing = () => t;
    globalThis.innerWidth = 1280; globalThis.innerHeight = 800; globalThis.devicePixelRatio = 1;
    t.record("write", { from: 0, to: 10 });
    check(t.events().length === 0, "off: nothing is recorded");
    t.enable();
    check(t.isEnabled() && t.events().length === 1 && t.events()[0].k === "trace", "on: it notes that it started");
    t.maxEvents = () => 5;
    t.maxBatchEvents = () => 3;
    for (let i = 0; i < 4; i++) {
        t.record("write", { n: i });
    }
    const sent = [];
    t.batchJson = (batch, skipped) => { sent.push({ batch, skipped }); return {}; };
    const fetchWas = globalThis.fetch;
    globalThis.fetch = () => Promise.resolve();
    globalThis.location = { origin: "https://example.test", href: "https://example.test/" };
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
    globalThis.fetch = fetchWas;
    delete globalThis.location;
    t.setContextResolver((node) => node.sessionId);
    t.noteLanding({ svType: () => "UoAiChat", sessionId: "f7ffavDpJ8c6FcDOa77uLA" });
    check(t.currentContextId() === "f7ffavDpJ8c6FcDOa77uLA" && t.events().slice(-1)[0].context === "f7ffavDpJ8c6FcDOa77uLA", "the context follows what the view landed on, through the app's resolver");

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
