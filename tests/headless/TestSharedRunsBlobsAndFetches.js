#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvBlobPool's reads and stores, and SvSyncableJsonGroup's
 * fetch, go through the shared-promise helpers (Object_sharedPromises)
 * instead of hand-kept promise maps and ivars.
 *
 * - blob reads of one hash share one database read; a missing blob is null
 *   and a later read looks again; a failed read rejects only its callers
 *   (no stray rejection) and the next read retries;
 * - stores of one blob share one write;
 * - a "fetching" state loaded from storage (the app closed mid-fetch) has no
 *   fetch behind it: asyncEnsureFetched fetches anyway (it returned
 *   undefined forever); callers share one fetch; a failed fetch is retried.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestSharedRunsBlobsAndFetches.js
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

const strayRejections = [];
process.on("unhandledRejection", (reason) => strayRejections.push(reason));

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

/** Counts the blob pool's database reads of a key, and can fail the next one. */
function instrumentReads (blobPool) {
    const idb = blobPool.idb();
    const original = idb.promiseAt.bind(idb);
    const probe = { reads: 0, failNext: false };
    idb.promiseAt = async (key) => {
        if (!key.endsWith(blobPool.metadataKeyForHash(""))) { // the bytes, not the metadata
            probe.reads++;
            if (probe.failNext) {
                probe.failNext = false;
                await tick();
                throw new Error("probe read failure");
            }
        }
        return original(key);
    };
    return probe;
}

/** Counts the blob pool's database writes. */
function instrumentWrites (blobPool) {
    const idb = blobPool.idb();
    const original = idb.promiseAtPut.bind(idb);
    const probe = { writes: 0 };
    idb.promiseAtPut = async (key, value) => {
        probe.writes++;
        return original(key, value);
    };
    return probe;
}

async function checkBlobPool () {
    const SvPersistentObjectPool = SvGlobals.get("SvPersistentObjectPool");
    const pool = SvPersistentObjectPool.newShared();
    pool.setName("TestSharedRunsBlobsAndFetches-" + Date.now());
    await pool.promiseOpen();
    const blobs = pool.blobPool();
    const writes = instrumentWrites(blobs);

    console.log("Blob stores");
    const blob = new Blob(["shared runs probe " + Date.now()], { type: "text/plain" });
    const hashes = await Promise.all([blobs.asyncStoreBlob(blob), blobs.asyncStoreBlob(blob), blobs.asyncStoreBlob(blob)]);
    check(hashes.every(h => h === hashes[0]), "three stores of one blob give one hash");
    check(writes.writes === 2, "and share one write: the bytes and the metadata (" + writes.writes + " puts)");
    await blobs.asyncStoreBlob(blob);
    check(writes.writes === 2, "a later store of the same blob is deduplicated (" + writes.writes + " puts)");

    console.log("\nBlob reads");
    const hash = hashes[0];
    const reads = instrumentReads(blobs);
    blobs.activeBlobs().delete(hash);
    const got = await Promise.all([blobs.asyncGetBlob(hash), blobs.asyncGetBlob(hash), blobs.asyncGetBlob(hash)]);
    check(reads.reads === 1, "three reads of one hash share one database read (" + reads.reads + ")");
    check(got.every(b => b === got[0]) && got[0].type === "text/plain" && (await got[0].text()) === (await blob.text()), "and get the one blob, with its stored type");

    const missing = "0".repeat(64);
    check((await blobs.asyncGetBlob(missing)) === null && (await blobs.asyncGetBlob(missing)) === null && reads.reads === 3, "a missing blob is null, and a later read looks again");

    blobs.activeBlobs().delete(hash);
    reads.failNext = true;
    const failing = [blobs.asyncGetBlob(hash), blobs.asyncGetBlob(hash)];
    const settled = await Promise.allSettled(failing);
    check(settled.every(r => r.status === "rejected" && /probe read failure/.test(r.reason.message)), "a failed read rejects its callers");
    const retried = await blobs.asyncGetBlob(hash);
    check(retried !== null && (await retried.text()) === (await blob.text()), "and the next read retries and gets the blob");

    pool.close && pool.close();
}

async function checkSyncableFetch () {
    const SvSyncableJsonGroup = SvGlobals.get("SvSyncableJsonGroup");
    const SvSyncCollectionSource = SvGlobals.get("SvSyncCollectionSource");
    const probe = { fetches: 0, failNext: false };
    const source = SvSyncCollectionSource.clone();
    source.asyncFetchItem = async () => {
        probe.fetches++;
        await tick();
        if (probe.failNext) {
            probe.failNext = false;
            throw new Error("probe fetch failure");
        }
        return null;
    };
    source.handleCloudItemError = null; // the real one deletes the cloud item it cannot read

    console.log("\nA syncable group's fetch");
    const loaded = SvSyncableJsonGroup.clone();
    loaded.setContentSource(source);
    loaded.setFetchState("fetching"); // as loaded from a record saved mid-fetch
    const fetched = await loaded.asyncEnsureFetched();
    check(fetched === loaded && loaded.isFetched() && probe.fetches === 1, "a \"fetching\" state loaded from storage still fetches (it returned " + String(fetched === loaded ? "the node" : fetched) + ")");

    const group = SvSyncableJsonGroup.clone();
    group.setContentSource(source);
    group.setFetchState("unfetched");
    const all = await Promise.all([group.asyncEnsureFetched(), group.asyncEnsureFetched(), group.asyncEnsureFetched()]);
    check(all.every(g => g === group) && probe.fetches === 2, "three callers share one fetch (" + (probe.fetches - 1) + ")");
    await group.asyncEnsureFetched();
    check(probe.fetches === 2, "a fetched group does not fetch again");

    const flaky = SvSyncableJsonGroup.clone();
    flaky.setContentSource(source);
    flaky.setFetchState("unfetched");
    probe.failNext = true;
    let failure = null;
    try {
        await flaky.asyncEnsureFetched();
    } catch (e) {
        failure = e;
    }
    check(failure && flaky.fetchState() === "fetchError", "a failed fetch rejects and records the error");
    await flaky.asyncEnsureFetched();
    check(flaky.isFetched() && probe.fetches === 4, "the next call fetches again");
}

async function main () {
    await boot();
    await checkBlobPool();
    await checkSyncableFetch();
    await tick();
    check(strayRejections.length === 0, "no stray rejections (" + strayRejections.map(r => r && r.message).join(", ") + ")");
    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
