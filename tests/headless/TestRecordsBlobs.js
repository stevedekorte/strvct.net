#!/usr/bin/env node

"use strict";

/**
 * Headless test: blobs on strvct's records server (Plans/Records Server,
 * step 5) — the content-addressed routes on files on disk, SvFsClient over
 * SvRecordsServerFsBackend, and blob GC from BlobRefs.
 *
 * - an image a document names goes up through SvFsClient (the direct PUT,
 *   not the base64 fallback) and comes back on another device from its URL,
 *   which needs no token;
 * - has-blobs tells stored from missing; upload-blob takes base64;
 * - refusals: another user's scope, bytes that do not hash to the claim, a
 *   bad hash, an upload URL with a wrong or expired signature, finalizing
 *   with no bytes, a blob over the limit, a blob nobody stored;
 * - blobs outlive a restart, beside the database;
 * - GC: an unnamed blob is marked, then deleted after the grace period; a
 *   named one is kept; asking for a blob or naming it again unmarks it; a
 *   deleted pool's blob goes the same way.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestRecordsBlobs.js
 */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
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

const USERS = { "token-alice": "alice", "token-bob": "bob" };
const DAY = 24 * 60 * 60 * 1000;
let server = null;
let baseUrl = null;

async function startServer (database) {
    server = createRecordsServer({ database, identity: new TokenIdentity(USERS) });
    baseUrl = "http://127.0.0.1:" + await server.http.listen(0) + "/records";
}

function backendFor (uid) {
    return SvGlobals.get("SvRecordsHttpBackend").clone().setBaseUrl(baseUrl).setAuthorizationHeaderFunction(async () => "Bearer token-" + uid);
}

function fsBackendFor (uid) {
    return SvGlobals.get("SvRecordsServerFsBackend").clone().setRecordsBackend(backendFor(uid));
}

const sha256 = bytes => "sha256:" + crypto.createHash("sha256").update(bytes).digest("hex");
const base64 = bytes => Buffer.from(bytes).toString("base64");

async function codeOf (promise) {
    try {
        await promise;
        return "none";
    } catch (error) {
        return error.code;
    }
}

function defineDoc () {
    (class TestBlobDoc extends SvGlobals.get("SvStorableNode") {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("imageHash", null);
                slot.setSlotType("String");
                slot.setAllowsNullValue(true);
                slot.setShouldStoreSlot(true);
            }
        }
    }).initThisClass();
}

/**
 * Commits a pool whose document names a blob; answers the pool id. The hash
 * comes from `hashFn`, called once the pool is open: opening a pool opens the
 * shared blob pool under its name, so a blob is stored after that.
 */
async function commitDocNaming (hashFn) {
    const pool = SvGlobals.get("SvPersistentObjectPool").newShared();
    pool.setName("TestRecordsBlobs-doc-" + crypto.randomUUID());
    pool.setRecordStore(SvGlobals.get("SvLocalRecordStore").clone().useMemoryMap());
    await pool.promiseOpen();
    pool.rootOrIfAbsentFromClosure(() => SvGlobals.get("TestBlobDoc").clone()).setImageHash(await hashFn(pool.blobPool()));
    await pool.commitStoreDirtyObjects();
    const cloud = SvGlobals.get("SvCloudRecordStore").clone().setBackend(backendFor("alice"));
    await pool.asyncCommitToCloud(cloud);
    return pool.poolId();
}

async function checkRoundTrip () {
    console.log("An image goes up and comes back");
    check(server.service.info().features.includes("blobs"), "the server offers blobs");
    const bytes = crypto.randomBytes(5000);
    let hex = null;
    const poolId = await commitDocNaming(async (blobPool) => {
        hex = await blobPool.asyncStoreBlob(new Blob([bytes], { type: "image/png" }));
        return hex;
    });

    const client = SvGlobals.get("SvFsClient").shared();
    const fsBackend = fsBackendFor("alice");
    let base64Uploads = 0;
    fsBackend.uploadBlob = async () => {
        base64Uploads++;
        throw new Error("the base64 fallback was not expected");
    };
    client.setBackend(fsBackend);
    check((await client.asyncFilterHashesMissingInCloud([hex])).join() === hex, "the server is missing the image");
    const uploaded = await client.asyncUploadLocalBlob({ hash: hex, scopeRootId: "alice", mimeType: "image/png" });
    check(uploaded.created === true && uploaded.bytes === 5000 && base64Uploads === 0, "SvFsClient uploads it by the signed PUT: " + JSON.stringify(uploaded));
    const has = await fsBackend.hasBlobs(["sha256:" + hex, sha256("other")]);
    check(has.existing.join() === "sha256:" + hex && has.missing.join() === sha256("other"), "has-blobs tells stored from missing");

    const url = await client.asyncBlobUrl(hex);
    const response = await fetch(url);
    const fetched = Buffer.from(await response.arrayBuffer());
    check(response.ok && fetched.equals(bytes) && response.headers.get("content-type") === "image/png", "another device fetches it from its URL, with no token: " + url.replace(baseUrl, "<base>"));
    const again = await client.asyncUploadLocalBlob({ hash: hex, scopeRootId: "alice" });
    check(again.created === false, "uploading it again stores nothing");
    return { poolId, hash: "sha256:" + hex, bytes };
}

async function checkBase64AndRefusals () {
    console.log("\nupload-blob, and refusals");
    const alice = fsBackendFor("alice");
    const bytes = Buffer.from("legacy path " + Date.now());
    const answer = await alice.uploadBlob({ hash: sha256(bytes), fileData: "data:text/plain;base64," + base64(bytes), scopeRootId: "alice", mimeType: "text/plain" });
    check(answer.created === true && (await (await fetch(await alice.blobUrl(sha256(bytes)))).text()) === bytes.toString(), "upload-blob takes base64 (a data URL too)");

    const other = Buffer.from("bob's try");
    check(await codeOf(fsBackendFor("bob").uploadBlob({ hash: sha256(other), fileData: base64(other), scopeRootId: "alice" })) === "permission-denied", "bob may not upload into alice's scope");
    check(await codeOf(alice.uploadBlob({ hash: sha256("claimed"), fileData: base64(other), scopeRootId: "alice" })) === "permission-denied", "bytes that do not hash to the claim are refused");
    check(await codeOf(alice.hasBlobs(["md5:abc"])) === "invalid-argument", "a hash that is not sha256:<hex> is refused");

    const put = Buffer.from("signed " + Date.now());
    const minted = await alice.blobUploadUrl({ hash: sha256(put), scopeRootId: "alice" });
    const forged = await fetch(minted.uploadUrl.replace(/signature=[0-9a-f]+/, "signature=" + "0".repeat(64)), { method: "PUT", body: put });
    check(forged.status === 403, "a PUT with a wrong signature is refused (" + forged.status + ")");
    const past = Date.now() - 1000;
    const expiredUrl = baseUrl + "/blobs/" + sha256(put) + "?expires=" + past + "&signature=" + server.blobs.signature(sha256(put), past);
    check((await fetch(expiredUrl, { method: "PUT", body: put })).status === 403, "a PUT on an expired upload URL is refused");
    check(await codeOf(alice.finalizeBlob({ hash: sha256(put), scopeRootId: "alice" })) === "failed-precondition", "finalizing before the bytes arrive is refused");
    check((await fetch(baseUrl + "/blobs/" + sha256("nobody stored this"))).status === 404, "a blob nobody stored is not found");

    const small = createRecordsServer({ identity: new TokenIdentity(USERS), maxBlobBytes: 10 });
    const smallUrl = "http://127.0.0.1:" + await small.http.listen(0) + "/records";
    const big = Buffer.from("more than ten bytes");
    const tooBig = SvGlobals.get("SvRecordsHttpBackend").clone().setBaseUrl(smallUrl).setAuthorizationHeaderFunction(async () => "Bearer token-alice")
        .callFunction("upload-blob", { hash: sha256(big), fileData: base64(big), scopeRootId: "alice" });
    check(await codeOf(tooBig) === "payload-too-large", "a blob over the server's limit is refused");
    await small.close();
}

async function checkRestart (database, image) {
    console.log("\nBlobs outlive the server");
    await server.close();
    await startServer(database);
    const response = await fetch(baseUrl + "/blobs/" + image.hash);
    check(response.ok && Buffer.from(await response.arrayBuffer()).equals(image.bytes), "a server restarted on the same database serves the image (files in " + path.basename(database) + ".blobs)");
}

async function upload (text) {
    const bytes = Buffer.from(text);
    await fsBackendFor("alice").uploadBlob({ hash: sha256(bytes), fileData: base64(bytes), scopeRootId: "alice" });
    return sha256(bytes);
}

async function checkGc (image) {
    console.log("\nBlob GC");
    const blobs = server.blobs;
    const loose = await upload("loose " + Date.now());
    const asked = await upload("asked for " + Date.now());
    const named = await upload("named later " + Date.now());
    const now = Date.now();
    const first = await blobs.sweep({ now });
    check(first.marked.includes(loose) && first.marked.includes(asked) && first.marked.includes(named) && !first.marked.includes(image.hash), "an unnamed blob is marked; the image a document names is not");

    await fsBackendFor("alice").hasBlobs([asked]);
    await backendFor("alice").callFunction("records-commit", { // any record naming it counts
        poolId: "names-it", baseVersion: 0, requestId: "names-it-1",
        writes: [{ poolId: "names-it", objectId: "names-it", payloadJson: JSON.stringify({ type: "Note", entries: [["image", named]] }) }], deletes: []
    });
    const later = await blobs.sweep({ now: now + DAY + 1 });
    check(later.deleted.includes(loose) && ![asked, named, image.hash].some(hash => later.deleted.includes(hash)), "past the grace period, an unnamed one is deleted, and only unnamed ones (" + later.deleted.length + ", with upload-blob's)");
    check((await fetch(baseUrl + "/blobs/" + loose)).status === 404 && !server.blobs.files().has(loose), "its file and row are gone");
    check(!later.deleted.includes(asked) && later.marked.includes(asked), "one asked for by has-blobs was unmarked, so it starts over");
    check(later.revived.includes(named), "one a new commit names is unmarked");

    await backendFor("alice").callFunction("records-delete-pool", { poolId: image.poolId });
    const afterDelete = await blobs.sweep({ now: now + 2 * DAY });
    const gone = await blobs.sweep({ now: now + 4 * DAY });
    check(afterDelete.marked.includes(image.hash) && gone.deleted.includes(image.hash), "a deleted pool's image is marked, then deleted");
}

async function main () {
    await boot();
    defineDoc();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "strvct-records-blobs-test-"));
    const database = path.join(dir, "records.sqlite");
    await startServer(database);
    try {
        const image = await checkRoundTrip();
        await checkBase64AndRefusals();
        await checkRestart(database, image);
        await checkGc(image);
    } finally {
        await server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
