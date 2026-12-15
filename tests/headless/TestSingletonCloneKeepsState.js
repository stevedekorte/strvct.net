#!/usr/bin/env node

"use strict";

/**
 * Headless test: clone() on a singleton whose shared instance exists answers
 * that instance unchanged. It used to run init() on it again, and
 * SvObjectPool's init clones SvBlobPool, so every pool made while the home
 * pool was open (each child pool, so each cloud document opened) gave the
 * open blob pool a new, unopened folder: its blobs read as missing, and the
 * next writes and collections went to the wrong place. Found in
 * Plans/Records Server step 5 as "the shared SvBlobPool emptied"; fixed
 * 2026-12-14.
 *
 * Usage (from this directory):  node TestSingletonCloneKeepsState.js
 */

const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

let passed = 0;
let failed = 0;
function check (condition, message) {
    if (condition) { passed++; console.log("  \x1b[32m✓\x1b[0m " + message); }
    else { failed++; console.log("  \x1b[31m✗\x1b[0m " + message); }
}

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");
    const SvBootLoader = SvGlobals.get("SvBootLoader");
    SvBootLoader._bootPath = "source/boot";
    await SvBootLoader.asyncRun();
}

async function openHomePool () {
    const pool = SvGlobals.get("SvPersistentObjectPool").shared();
    pool.setName("TestSingletonCloneKeepsState-" + crypto.randomUUID());
    pool.setRecordStore(SvGlobals.get("SvLocalRecordStore").clone().useMemoryMap());
    await pool.promiseOpen();
    return pool;
}

async function main () {
    await boot();
    const home = await openHomePool();
    const blobPool = home.blobPool();
    const folder = blobPool.idb();
    const hash = await blobPool.asyncStoreBlob(new Blob([crypto.randomBytes(500)], { type: "image/png" }));

    console.log("\nA pool made while the home pool is open");
    const child = SvGlobals.get("SvObjectPool").clone();
    check(child.blobPool() === blobPool, "it shares the home pool's blob pool");
    check(blobPool.idb() === folder, "the blob pool keeps its open folder");
    check(blobPool.name() === home.blobPoolName(), "…and its name: " + blobPool.name());
    check(await blobPool.asyncHasBlob(hash), "a blob stored before is still found");

    console.log("\nA child pool the record store makes");
    const placed = home.recordStore().newChildPool(crypto.randomUUID(), null, "a");
    check(placed.blobPool() === blobPool && blobPool.idb() === folder, "the same blob pool, on the same folder");
    check(await blobPool.asyncHasBlob(hash), "the blob is still found");

    console.log("\nclone() on any singleton that exists");
    const SvBlobPool = SvGlobals.get("SvBlobPool");
    check(SvBlobPool.clone() === blobPool && blobPool.isOpen() && blobPool.idb() === folder, "SvBlobPool.clone() answers the open shared pool untouched");
    const name = home.name();
    check(SvGlobals.get("SvPersistentObjectPool").clone() === home && home.name() === name, "SvPersistentObjectPool.clone() keeps the open pool's name: " + home.name());

    await home.promiseClose();
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed === 0 ? 0 : 1);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
