#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvCloudRecordStore asks its server records-info
 * (docs/Persistence/Records Protocol, Versioning) before its first commit.
 *
 * - a version-1 server's limits and features are used;
 * - a server older than records-info is asked records-limits and read as
 *   version 1 with no features;
 * - a server naming a major version this client does not know refuses every
 *   later call, with an error that says so, and no commit reaches it;
 * - a server that answers neither leaves the default limits, warns once, and
 *   the commit goes on.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestRecordsServerInfo.js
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

/** A backend answering the named routes from `answers` (a function throws; a missing name is unknown); it logs every call. */
function fakeBackend (answers) {
    const calls = [];
    return {
        calls: calls,
        callFunction: async (name, args) => {
            calls.push(name);
            const answer = answers[name];
            if (answer === undefined) {
                throw Object.assign(new Error("unknown route " + name), { code: "not-found" });
            }
            return typeof answer === "function" ? answer(args) : answer;
        }
    };
}

const committed = { status: "committed", version: 1 };
const commitOf = () => ({ poolId: "p", baseVersion: 0, requestId: "r" + Math.random(), writes: [], deletes: [] });

function storeOver (backend) {
    return SvGlobals.get("SvCloudRecordStore").clone().setBackend(backend).setServerInfoWaitMs(200);
}

async function checkVersionOne () {
    console.log("A version-1 server");
    const backend = fakeBackend({
        "records-info": { protocolVersion: 1, features: ["watch"], limits: { backing: "test", maxOpsPerCommit: 7, maxBytesPerCommit: 99 } },
        "records-commit": committed
    });
    const store = storeOver(backend);
    check(store.maxOpsPerCommit() === 6000 && !store.hasFeature("watch"), "before it is asked: the default limits, no features");
    const answer = await store.asyncCommit(commitOf());
    check(answer.status === "committed", "a commit goes");
    check(store.maxOpsPerCommit() === 7 && store.maxBytesPerCommit() === 99, "with the server's limits");
    check(store.hasFeature("watch") && !store.hasFeature("other"), "and the features it names");
    await store.asyncCommit(commitOf());
    check(backend.calls.filter(n => n === "records-info").length === 1 && !backend.calls.includes("records-limits"), "info is asked once; records-limits never");
}

async function checkOlderServer () {
    console.log("\nA server older than records-info");
    const backend = fakeBackend({
        "records-limits": { backing: "old", maxOpsPerCommit: 450, maxBytesPerCommit: 4096 },
        "records-commit": committed
    });
    const store = storeOver(backend);
    await store.asyncCommit(commitOf());
    check(store.serverInfo().protocolVersion === 1 && store.serverInfo().features.length === 0, "reads as version 1 with no features");
    check(store.maxOpsPerCommit() === 450, "its records-limits are used");
}

async function checkUnknownVersion () {
    console.log("\nA server with a version this client does not know");
    const backend = fakeBackend({
        "records-info": { protocolVersion: 2, features: [], limits: { maxOpsPerCommit: 10 } },
        "records-commit": committed,
        "records-open": { pool: null }
    });
    const store = storeOver(backend);
    let commitError = null;
    try {
        await store.asyncCommit(commitOf());
    } catch (e) {
        commitError = e;
    }
    check(commitError && commitError.code === "unsupported-protocol-version" && /version 2/.test(commitError.message), "a commit is refused with an error that names the version (" + (commitError && commitError.message) + ")");
    check(!backend.calls.includes("records-commit"), "and does not reach the server");
    let openError = null;
    try {
        await store.asyncOpen("p");
    } catch (e) {
        openError = e;
    }
    check(openError && openError.code === "unsupported-protocol-version" && !backend.calls.includes("records-open"), "later reads are refused too");
}

async function checkSilentServer () {
    console.log("\nA server that answers neither");
    const backend = fakeBackend({ "records-commit": committed });
    const store = storeOver(backend);
    const warnings = [];
    const warn = console.warn;
    console.warn = (...args) => warnings.push(args.join(" "));
    try {
        const first = await store.asyncCommit(commitOf());
        await store.asyncCommit(commitOf());
        check(first.status === "committed" && store.maxOpsPerCommit() === 6000 && store.serverInfo() === null, "the commit goes, with the default limits");
    } finally {
        console.warn = warn;
    }
    check(warnings.length === 1 && /records-info failed/.test(warnings[0]), "one warning (" + warnings.length + ")");
    check(backend.calls.filter(n => n === "records-info").length === 2, "and the next commit asks again");
}

async function main () {
    await boot();
    await checkVersionOne();
    await checkOlderServer();
    await checkUnknownVersion();
    await checkSilentServer();
    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
