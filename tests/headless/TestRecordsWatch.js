#!/usr/bin/env node

"use strict";

/**
 * Headless test: live updates from strvct's records server (Plans/Records
 * Server, step 4) — records-watch over Server-Sent Events, and the client's
 * pool-version sources.
 *
 * - the server offers "watch", so asyncForCloudStore picks the watch source;
 * - a commit's version reaches a watcher, which pulls just the change;
 * - a watch that opens behind the server is told the version at once (a gap heals);
 * - a pool watched before it exists is told of its creation;
 * - a pool in a scope the watcher may not read is refused, and its commits
 *   are not told, nor a pool created there later;
 * - watching another pool reopens the stream with it;
 * - a server that goes away and comes back: the watch reopens and hears again;
 * - a stopped watch is gone from the server;
 * - polling hears commits too, and backs off from a server that is down;
 * - an app can feed a plain SvPoolVersionSource itself.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestRecordsWatch.js
 */

const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

const { createRecordsServer, TokenIdentity } = require(path.join(strvctRoot, "server/records"));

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

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Waits until cond() holds, up to ms; answers whether it did. */
async function until (cond, ms = 2000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond()) return true;
        await sleep(10);
    }
    return cond();
}

const USERS = { "token-alice": "alice", "token-bob": "bob" };
let server = null;
let port = 0;

async function startServer (atPort = 0) {
    server = createRecordsServer({ database: ":memory:", identity: new TokenIdentity(USERS), heartbeatMs: 50 });
    port = await server.http.listen(atPort);
}

function backendFor (uid) {
    return SvGlobals.get("SvRecordsHttpBackend").clone()
        .setBaseUrl("http://127.0.0.1:" + port + "/records")
        .setAuthorizationHeaderFunction(async () => "Bearer token-" + uid);
}

function cloudFor (uid) {
    return SvGlobals.get("SvCloudRecordStore").clone().setBackend(backendFor(uid));
}

let requestCount = 0;
async function commit (uid, poolId, baseVersion) {
    const answer = await backendFor(uid).callFunction("records-commit", {
        poolId, baseVersion, requestId: "req-" + (++requestCount),
        writes: [{ poolId, objectId: poolId, payloadJson: JSON.stringify({ n: baseVersion + 1 }) }], deletes: []
    });
    return answer.version;
}

/** A delegate that records what it is told and pulls each change, as a follower would. */
function newFollower (cloud) {
    const follower = {
        told: [],
        pulled: [],
        onPoolVersionSourceNewerVersion (source, poolId, version) {
            follower.told.push(poolId + "@" + version);
            if (cloud) {
                cloud.asyncReadChanges(poolId, source.heldVersions().get(poolId)).then((changes) => {
                    follower.pulled.push(poolId + ":" + changes.rows.length + "@" + changes.version);
                    source.noteHeldVersion(poolId, changes.version);
                });
            }
        },
        heard: (entry) => follower.told.includes(entry)
    };
    return follower;
}

async function checkWatch () {
    console.log("Watching through the server's stream");
    const cloud = cloudFor("alice");
    const source = await SvGlobals.get("SvPoolVersionSource").asyncForCloudStore(cloud);
    check(cloud.hasFeature("watch") && source.svType() === "SvWatchPoolVersionSource", "the server offers watch, and the watch source is chosen (" + source.svType() + ")");

    await commit("alice", "doc", 0);
    const follower = newFollower(cloud);
    source.setDelegate(follower).setMinRetryMs(50).watchPool("doc", 1).watchPool("later", 0).start();
    check(await until(() => source.isConnected()) && follower.told.length === 0, "the stream opens; nothing is told while the held versions are current");

    await commit("alice", "doc", 1);
    check(await until(() => follower.pulled.includes("doc:1@2")), "a commit's version is told, and the follower pulls just the change: " + follower.pulled.join(", "));
    check(source.heldVersions().get("doc") === 2, "the source holds the version the follower pulled");

    await commit("alice", "later", 0);
    check(await until(() => follower.heard("later@1")), "a pool watched before it existed is told of its creation");
    return { source, follower };
}

async function checkGapHeals () {
    console.log("\nA watch that opens behind the server");
    await commit("alice", "doc", 2);
    await commit("alice", "doc", 3);
    const source = SvGlobals.get("SvWatchPoolVersionSource").clone().setCloudStore(cloudFor("alice"));
    const follower = newFollower(null);
    source.setDelegate(follower).watchPool("doc", 2).start();
    check(await until(() => follower.heard("doc@4")), "is told the current version when it opens: " + follower.told.join(", "));
    source.stop();
}

async function checkRefusals () {
    console.log("\nA scope the watcher may not read");
    const source = SvGlobals.get("SvWatchPoolVersionSource").clone().setCloudStore(cloudFor("bob"));
    const follower = newFollower(null);
    source.setDelegate(follower).watchPool("doc", 0).watchPool("alice-later", 0).start();
    check(await until(() => source.isConnected()) && source.refusedPoolIds().includes("doc"), "alice's pool is refused to bob: " + JSON.stringify(source.refusedPoolIds()));
    await commit("alice", "doc", 4);
    await commit("alice", "alice-later", 0);
    await sleep(150);
    check(follower.told.length === 0, "bob is told nothing of her commits, nor of the pool she created later (" + follower.told.join(", ") + ")");
    source.stop();
}

async function checkWatchedSetChange (watched) {
    console.log("\nWatching another pool");
    const before = watched.source.connectionCount();
    await commit("alice", "third", 0);
    watched.source.watchPool("third", 0);
    check(await until(() => watched.follower.heard("third@1")) && watched.source.connectionCount() === before + 1, "the stream reopens with it, and its version is told");
}

async function checkReconnect (watched) {
    console.log("\nThe server goes away and comes back");
    const before = watched.source.connectionCount();
    const oldPort = port;
    await server.http.close();
    check(await until(() => !watched.source.isConnected()), "the watch sees the stream end");
    await server.storage.close();
    await startServer(oldPort);
    check(await until(() => watched.source.isConnected(), 4000) && watched.source.connectionCount() === before + 1, "it reopens on the server that came back");
    await commit("alice", "fresh", 0);
    watched.source.watchPool("fresh", 0);
    await commit("alice", "fresh", 1);
    check(await until(() => watched.follower.heard("fresh@2")), "and hears commits there");
    watched.source.stop();
    check(await until(() => server.http.watchStreamCount() === 0 && server.notifier.listenerCount() === 0), "a stopped watch is gone from the server (streams " + server.http.watchStreamCount() + ", listeners " + server.notifier.listenerCount() + ")");
}

async function checkPolling () {
    console.log("\nPolling");
    await commit("alice", "polled", 0);
    const cloud = cloudFor("alice");
    const source = SvGlobals.get("SvPollingPoolVersionSource").clone().setCloudStore(cloud).setIntervalMs(30);
    const follower = newFollower(cloud);
    source.setDelegate(follower).watchPool("polled", 1).start();
    await commit("alice", "polled", 1);
    check(await until(() => follower.pulled.includes("polled:1@2")), "a poll hears the commit, and the follower pulls it: " + follower.pulled.join(", "));
    source.stop();

    const down = SvGlobals.get("SvPollingPoolVersionSource").clone().setIntervalMs(20).setMaxIntervalMs(80);
    down.setCloudStore(SvGlobals.get("SvCloudRecordStore").clone().setBackend(SvGlobals.get("SvRecordsHttpBackend").clone().setBaseUrl("http://127.0.0.1:1/records")));
    const warn = console.warn;
    console.warn = () => {};
    down.watchPool("x", 0).start();
    const backedOff = await until(() => down.waitMs() === 80);
    down.stop();
    console.warn = warn;
    check(backedOff && down.pollCount() === 0, "a server that is down: the wait doubles up to its limit (" + down.waitMs() + "ms)");
}

function checkAppFed () {
    console.log("\nA source the app feeds");
    const source = SvGlobals.get("SvPoolVersionSource").clone();
    const follower = newFollower(null);
    source.setDelegate(follower).watchPool("p", 3);
    source.hearVersion("p", 3);
    source.hearVersion("other", 9);
    source.hearVersion("p", 4);
    source.noteHeldVersion("p", 4);
    source.hearVersion("p", 4);
    check(follower.told.join(",") === "p@4", "only a newer version of a watched pool is told: " + follower.told.join(","));
}

async function main () {
    await boot();
    await startServer();
    try {
        const watched = await checkWatch();
        await checkGapHeals();
        await checkRefusals();
        await checkWatchedSetChange(watched);
        await checkReconnect(watched);
        await checkPolling();
        checkAppFed();
    } finally {
        await server.http.close();
        await server.storage.close();
    }
    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
