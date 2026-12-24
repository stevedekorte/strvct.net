#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvEventSetListener hands its target, delegate and capture
 * setting to its listeners when it starts, not on every change before that.
 *
 * A tile has many listeners, and the early copies were about a fifth of the time
 * a long column took to open (docs/Plans/Navigation Feedback, "Long columns").
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestEventSetListener.js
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

/** Stands in for a DOM element: remembers what is registered on it. */
function newTarget () {
    const target = new EventTarget();
    target.registered = [];
    target.addEventListener = (name, fn, options) => target.registered.push({ name, fn, capture: options.capture });
    target.removeEventListener = (name, fn) => {
        target.registered = target.registered.filter(r => !(r.name === name && r.fn === fn));
    };
    target.names = () => target.registered.map(r => r.name).sort().join(",");
    return target;
}

const newDelegate = () => ({ onFocus: () => true, onBlur: () => true, onFocusCapture: () => true });

function main () {
    const first = newTarget(), second = newTarget();
    const delegate = newDelegate();
    const set = SvGlobals.get("SvFocusListener").clone().setListenTarget(first).setDelegate(delegate);

    console.log("Before it starts");
    check(first.registered.length === 0, "nothing is registered");
    check(set.allEventListeners().every(l => l.delegate() === null), "and nothing has been copied to the listeners yet");

    console.log("\nStarting");
    set.setIsListening(true);
    check(first.names() === "blur,focus", "the events the delegate handles are registered: " + first.names());
    check(set.allEventListeners().every(l => l.delegate() === delegate && l.listenTarget() === first), "every listener has the target and delegate");

    console.log("\nChanging the target while listening");
    set.setListenTarget(second);
    check(first.registered.length === 0, "the old target is let go");
    check(second.names() === "blur,focus", "the new one is registered");

    console.log("\nStopping, changing, and starting again");
    set.setIsListening(false);
    check(second.registered.length === 0, "stopping unregisters");
    set.setUseCapture(true).setListenTarget(first).setIsListening(true);
    check(first.names() === "focus" && first.registered[0].capture === true, "a capture setting made while stopped is used");

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

boot().then(main).catch((e) => {
    console.error("Test run failed:", e);
    process.exit(1);
});
