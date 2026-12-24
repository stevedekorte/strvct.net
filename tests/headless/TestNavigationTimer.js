#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvNavigationTimer and SvTapTiming, the opt-in tap timing
 * (Plans/Navigation Feedback), and the load meter they use.
 *
 * Checks:
 *   - off by default (no window here): isTiming() is false, no meter is set;
 *   - a timed tap runs its handler once, and its parts add up to tapToPaint;
 *   - loads: only the outermost of nested loads is timed, only during the
 *     tap's own turn, and a load that throws leaves the meter usable;
 *   - a pool's meteredLoad() goes through the meter, and without one just runs;
 *   - a second tap finishes the first as interrupted;
 *   - content changed after the paint sets settledAt, before it does not;
 *   - report() gives one line per tap, slowest first.
 *
 * The browser half (paint, MutationObserver) needs a browser; the clock and
 * the frame are faked here.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestNavigationTimer.js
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

function newTimer () {
    const timer = SvGlobals.get("SvNavigationTimer").shared(); // a singleton: start each test clean
    timer.reset().setCurrent(null).setVisitedNodes(new WeakSet());
    let time = 1000;
    timer.now = () => time;
    timer.advance = (ms) => { time += ms; };
    timer.watchContent = () => {};   // MutationObserver
    timer.countRequests = () => {};  // resource timing
    return timer;
}

function tileTitled (title) {
    const node = SvGlobals.get("SvTitledNode").clone().setTitle(title);
    return { node: () => node, column: () => null };
}

const turnAndPaint = () => new Promise(resolve => setTimeout(resolve, 10)); // the turn's microtask, then the faked frame

async function testTap () {
    console.log("One tap");
    const timer = newTimer();
    let runs = 0;
    timer.timeTap(tileTitled("Goblin"), { timeStamp: 990 }, () => {
        runs++;
        timer.measureLoad(() => {
            timer.advance(20);
            timer.measureLoad(() => timer.advance(5)); // nested: inside the outer's time
        });
        timer.advance(15);
    });
    const timing = timer.current();
    timer.advance(30); // the end-of-event sync
    await turnAndPaint();
    timer.measureLoad(() => timer.advance(7)); // after the turn: not the tap's wait
    timer.finish(timing);
    const row = timing.asRow();
    check(runs === 1, "the handler runs once");
    check(row.busy === 10 && row.handler === 40 && row.sync === 30, "busy, handler and sync are separated: " + JSON.stringify(row));
    check(row.loads === 1 && row.loading === 25, "nested loads are timed once, and a load after the turn is not counted");
    check(row.tapToPaint === row.busy + row.handler + row.sync + row.draw, "the parts add up to tapToPaint");
    check(row.first === true && row.node.includes("Goblin"), "it names the node, and says this was the first visit");
    check(timer.current() === null && timer.timings().length === 1, "a finished tap is kept");
}

async function testInterruptedAndRevisited () {
    console.log("\nA second tap");
    const timer = newTimer();
    const tile = tileTitled("Goblin");
    timer.timeTap(tile, null, () => {});
    timer.current().setSettledAt(1000);
    timer.timeTap(tile, null, () => {});
    await turnAndPaint();
    const [first] = timer.timings();
    check(timer.timings().length === 1 && first.wasInterrupted() && first.settledAt() === null, "finishes the first, as interrupted and with no settled time");
    check(timer.current().isFirstVisit() === false, "the same node again is not a first visit");
    let threw = false;
    try {
        timer.timeTap(tile, null, () => { throw new Error("handler failed"); });
    } catch (e) {
        threw = e.message === "handler failed";
    }
    check(threw && timer.current().handledAt() !== null, "a handler's error still reaches the caller");
    await turnAndPaint();
}

function testLoadMeter () {
    console.log("\nThe load meter");
    const Pool = SvGlobals.get("SvObjectPool");
    const load = Pool.prototype.meteredLoad;
    check(Pool.loadMeter() === null && load.call({}, () => 3) === 3, "none by default: the load just runs");
    const calls = [];
    Pool.setLoadMeter({ measureLoad: (fn) => { calls.push(1); return fn(); } });
    check(load.call({}, () => 4) === 4 && calls.length === 1, "a load goes through the meter and returns its result");
    check(SvGlobals.get("SvPersistentObjectPool").loadMeter() === Pool.loadMeter(), "one meter for every pool class");
    Pool.setLoadMeter(null);

    const timer = newTimer();
    timer.setCurrent(SvGlobals.get("SvTapTiming").clone());
    try {
        timer.measureLoad(() => { throw new Error("bad record"); });
    } catch { /* expected */ }
    timer.measureLoad(() => timer.advance(3));
    check(timer.current().loadCount() === 2 && timer.current().loadMs() === 3, "a load that throws leaves the meter usable");
}

function testSettling () {
    console.log("\nLate content");
    const timer = newTimer();
    timer.waitForQuiet = () => {};
    const timing = SvGlobals.get("SvTapTiming").clone().setInputAt(1000);
    timer.onContentChanged(timing, 0);
    check(timing.settledAt() === null, "a change before the paint is not late");
    timing.setPaintedAt(1000);
    timer.advance(250);
    timer.onContentChanged(timing, 0);
    check(timing.asRow().tapToSettled === 250, "a change after the paint is");
}

function testReport () {
    console.log("\nThe report");
    const timer = newTimer();
    check(timer.report() === "no taps timed yet", "says so when there is nothing");
    [["fast", 5], ["slow", 500]].forEach(([title, ms]) => {
        timer.timings().push(SvGlobals.get("SvTapTiming").clone().setTitle(title).setInputAt(0).setPaintedAt(ms));
    });
    const lines = timer.report().split("\n");
    check(lines.length === 3 && lines[1].includes("slow") && lines[2].includes("fast"), "one line per tap under a header, slowest first");
}

(async () => {
    globalThis.requestAnimationFrame = (fn) => fn();
    await boot();
    check(SvGlobals.get("SvNavigationTimer").isTiming() === false, "off without ?navtiming=1");
    await testTap();
    await testInterruptedAndRevisited();
    testLoadMeter();
    testSettling();
    testReport();
    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail > 0 ? 1 : 0);
})().catch((e) => {
    console.error("Test run failed:", e);
    process.exit(1);
});
