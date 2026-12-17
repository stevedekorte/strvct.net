#!/usr/bin/env node

"use strict";

/**
 * Headless test: a strvct object pool syncs through strvct's own records
 * server (server/records: SQLite, the dev identity, HTTP) with
 * SvCloudRecordStore over SvRecordsHttpBackend (Plans/Records Server, step 3).
 *
 * - a pool commits to the server, opens from it into another device's store
 *   and reads the same objects; an edit there commits back, and the first
 *   device reads just the change;
 * - the scope lists the document's row, cut to its row entries;
 * - the records outlive the server: a restart on the same file reads them;
 * - blob references are recorded from the payloads;
 * - commits that arrive together are serialized: one creates the pool, the
 *   rest conflict;
 * - the HTTP layer: the dev identity refuses another machine, an unknown
 *   route is not found, a body that is not JSON is refused, and an allowed
 *   origin gets CORS headers.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestRecordsServer.js
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

const { createRecordsServer, DevIdentity } = require(path.join(strvctRoot, "server/records"));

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

const HASH = "ab".repeat(32);

function defineClasses () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");

    (class TestServerNote extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("text", "");
                slot.setSlotType("String");
                slot.setShouldStoreSlot(true);
            }
        }
    }).initThisClass();

    (class TestServerDoc extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("docTitle", "");
                slot.setSlotType("String");
                slot.setShouldStoreSlot(true);
            }
            {
                const slot = this.newSlot("imageHash", null);
                slot.setSlotType("String");
                slot.setAllowsNullValue(true);
                slot.setShouldStoreSlot(true);
            }
        }
        initPrototype () {
            this.setShouldStoreSubnodes(true);
        }
    }).initThisClass();
}

function cloudOver (baseUrl) {
    const backend = SvGlobals.get("SvRecordsHttpBackend").clone().setBaseUrl(baseUrl);
    return SvGlobals.get("SvCloudRecordStore").clone().setBackend(backend);
}

async function newDevicePool (name) {
    const pool = SvGlobals.get("SvPersistentObjectPool").newShared();
    pool.setName(name);
    pool.setRecordStore(SvGlobals.get("SvLocalRecordStore").clone().useMemoryMap());
    await pool.promiseOpen();
    return pool;
}

async function checkPoolSync (cloud, server) {
    console.log("A pool syncs through the server");
    const pool = await newDevicePool("TestRecordsServer-a");
    const doc = pool.rootOrIfAbsentFromClosure(() => SvGlobals.get("TestServerDoc").clone());
    doc.setDocTitle("Plans");
    doc.setImageHash(HASH);
    ["one", "two"].forEach((text) => {
        const note = SvGlobals.get("TestServerNote").clone();
        note.setText(text);
        doc.addSubnode(note);
    });
    await pool.commitStoreDirtyObjects();
    const first = await pool.asyncCommitToCloud(cloud);
    check(first.status === "committed" && first.version === 1, "the first commit creates the pool at version 1: " + JSON.stringify(first));
    check(cloud.maxOpsPerCommit() === 6000 && cloud.serverInfo().limits.backing === "sqlite", "the client read the server's info");

    const opened = await cloud.asyncOpen(pool.poolId());
    check(opened && opened.version === 1 && opened.root.scopeId === "local" && opened.root.ownerUid === "local", "it opens, in the local user's home scope");
    const store2 = SvGlobals.get("SvLocalRecordStore").clone().useMemoryMap();
    const pool2 = await store2.asyncImportOpenedPool(opened);
    const doc2 = pool2.rootObject();
    check(doc2.docTitle() === "Plans" && doc2.subnodes().map(n => n.text()).join(",") === "one,two", "another device reads the same objects");

    doc2.subnodes()[1].setText("two, edited");
    await pool2.commitStoreDirtyObjects();
    const second = await pool2.asyncCommitToCloud(cloud);
    check(second.status === "committed" && second.version === 2, "its edit commits at version 2: " + JSON.stringify(second));
    const changes = await cloud.asyncReadChanges(pool.poolId(), 1);
    check(changes.version === 2 && changes.rows.length === 1 && JSON.parse(changes.rows[0].payloadJson).entries.some(e => e[1] === "two, edited"), "the first device reads just the changed record");

    const listing = await cloud.asyncScopeRootRows("local");
    const row = listing.rows.find(r => r.poolId === pool.poolId());
    check(listing.isComplete && row && JSON.parse(row.payloadJson).entries.every(e => ["title", "subtitle", "thumbnailHash", "rowDetailsJson"].includes(e[0])), "the scope lists the document's row, cut to its row entries");
    check((await server.storage.poolsReferencingBlob("sha256:" + HASH)).includes(pool.poolId()), "the image's blob hash is recorded as referenced");
    return { poolId: pool.poolId(), recordCount: (await cloud.asyncOpen(pool.poolId())).records.length };
}

async function checkRestart (database, before) {
    console.log("\nThe records outlive the server");
    const again = createRecordsServer({ database });
    const port = await again.http.listen(0);
    const opened = await cloudOver("http://127.0.0.1:" + port + "/records").asyncOpen(before.poolId);
    check(opened && opened.version === 2 && opened.records.length === before.recordCount, "a server restarted on the same file opens the pool at version 2, every record (" + (opened ? opened.version + ", " + opened.records.length + " of " + before.recordCount : "null") + ")");
    await again.http.close();
    await again.storage.close();
}

async function post (baseUrl, route, body, headers) {
    const response = await fetch(baseUrl + "/" + route, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers || {}), body });
    return { status: response.status, headers: response.headers, json: await response.json().catch(() => null) };
}

async function checkHttp (baseUrl) {
    console.log("\nThe HTTP layer");
    let refusal = null;
    try {
        new DevIdentity().callerOf({ socket: { remoteAddress: "10.0.0.5" } });
    } catch (e) {
        refusal = e;
    }
    check(refusal && refusal.code === "permission-denied", "the dev identity refuses a request from another machine");
    const unknown = await post(baseUrl, "records-nothing", "{}");
    check(unknown.status === 404 && unknown.json.code === "not-found", "an unknown route is not found");
    const notJson = await post(baseUrl, "records-open", "{oops");
    check(notJson.status === 400 && notJson.json.code === "invalid-argument", "a body that is not JSON is refused");
    const preflight = await fetch(baseUrl + "/records-open", { method: "OPTIONS", headers: { Origin: "http://localhost:8000" } });
    check(preflight.status === 204 && preflight.headers.get("access-control-allow-origin") === "http://localhost:8000", "an allowed origin's preflight is answered");
    const stranger = await fetch(baseUrl + "/records-open", { method: "OPTIONS", headers: { Origin: "http://evil.example" } });
    check(stranger.headers.get("access-control-allow-origin") === null, "another origin gets no CORS headers");
}

async function checkConcurrentCommits (baseUrl) {
    console.log("\nCommits that arrive together are one transaction at a time");
    const backend = SvGlobals.get("SvRecordsHttpBackend").clone().setBaseUrl(baseUrl);
    const commitAt = (i) => backend.callFunction("records-commit", { poolId: "race", baseVersion: 0, requestId: "race-" + i, writes: [{ poolId: "race", objectId: "race", payloadJson: JSON.stringify({ i }) }], deletes: [] });
    const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => commitAt(i)));
    const statuses = answers.map(a => a.status);
    check(statuses.filter(s => s === "committed").length === 1 && statuses.filter(s => s === "conflict").length === 11, "twelve creates of one pool: one commits, eleven conflict (" + statuses.join(",") + ")");
    const reads = await Promise.all(Array.from({ length: 6 }, () => backend.callFunction("records-open", { poolId: "race" })));
    check(reads.every(r => r.pool && r.pool.version === 1), "and reads alongside see version 1");
}

async function main () {
    await boot();
    defineClasses();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "strvct-records-"));
    const database = path.join(dir, "records.sqlite");
    const server = createRecordsServer({ database, allowedOrigins: ["http://localhost:8000"] });
    const baseUrl = "http://127.0.0.1:" + await server.http.listen(0) + "/records";
    try {
        const before = await checkPoolSync(cloudOver(baseUrl), server);
        await checkHttp(baseUrl);
        await checkConcurrentCommits(baseUrl);
        await server.http.close();
        await server.storage.close();
        await checkRestart(database, before);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
