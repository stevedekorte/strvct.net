#!/usr/bin/env node

"use strict";

/**
 * Headless test: strvct's records server (server/records, SQLite) passes the
 * records protocol's conformance suite (server/records/conformance), called
 * over HTTP through SvRecordsHttpBackend, as a strvct app would call it.
 * Callers are told apart by bearer tokens (TokenIdentity); each case gets a
 * fresh server and an empty in-memory database.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestRecordsServerConformance.js
 */

const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

const { createRecordsServer, TokenIdentity } = require(path.join(strvctRoot, "server/records"));
const { runConformance, callers } = require(path.join(strvctRoot, "server/records/conformance/recordsConformance"));

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

const tokenOf = uid => "token-" + uid;

/** The suite's view of a fresh SQLite server per case, over HTTP. */
function httpHarness () {
    const usersByToken = Object.fromEntries(Object.values(callers).map(uid => [tokenOf(uid), uid]));
    let current = null;
    let baseUrl = null;
    return {
        name: "strvct records server (SQLite, over HTTP)",
        reset: async () => {
            if (current) {
                await current.http.close();
                await current.storage.close();
            }
            current = createRecordsServer({ database: ":memory:", identity: new TokenIdentity(usersByToken) });
            baseUrl = "http://127.0.0.1:" + await current.http.listen(0) + "/records";
        },
        callerAs: (uid) => SvGlobals.get("SvRecordsHttpBackend").clone()
            .setBaseUrl(baseUrl)
            .setAuthorizationHeaderFunction(uid ? async () => "Bearer " + tokenOf(uid) : null),
        grant: (scopeId, uid, access) => current.authorizer.setRole(scopeId, uid, access === "write" ? "editor" : "viewer"),
        makePublic: scopeId => current.authorizer.setVisibility(scopeId, "public"),
        homeScopeOf: uid => current.authorizer.homeScopeOf(uid),
        close: async () => {
            await current.http.close();
            await current.storage.close();
        }
    };
}

async function main () {
    await boot();
    const harness = httpHarness();
    const { failed } = await runConformance(harness, { only: process.argv[2] });
    await harness.close();
    process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
