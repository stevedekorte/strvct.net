#!/usr/bin/env node

"use strict";

/**
 * Headless test: a commit that landed in the cloud without its answer arriving
 * (the page reloaded, or the connection dropped, while it was in flight) is
 * recognized as this device's own, and no edit made since is lost.
 *
 * Found on dev 2026-12-24: reloading the page while a campaign's save was in
 * flight left the local copy a version behind. The next save met a conflict,
 * and the document reloaded the cloud's copy over the user's newer edit, with
 * "another device edited it". See SvObjectPool_unansweredCommits.
 *
 * What must still be a conflict: a commit another device made, on its own or
 * after ours.
 *
 * Usage (from this directory):  node TestUnansweredCommit.js
 */

const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

let passed = 0;
let failed = 0;

function check (condition, message) {
    if (condition) {
        passed++;
        console.log("  \x1b[32m✓\x1b[0m " + message);
    } else {
        failed++;
        console.log("  \x1b[31m✗\x1b[0m " + message);
    }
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

function defineClasses () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");
    (class TestUnItem extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("text", "");
                slot.setSlotType("String");
                slot.setShouldStoreSlot(true);
                slot.setIsInCloudJson(true);
            }
        }
    }).initThisClass();
    (class TestUnDoc extends SvStorableNode {
        initPrototype () {
            this.setShouldStoreSubnodes(true);
        }
    }).initThisClass();
}

const g = (name) => SvGlobals.get(name);

/** A cloud that can lose a commit: after it landed ("landed"), or before it arrived ("lost"); or fail to answer about an earlier one. */
function newCloud () {
    const memory = g("SvMemoryRecordStore").clone();
    const cloud = { memory, nextCommit: null, failsLookups: false, isOffline: false, losesAnswerOf: null, commits: [], limits: { maxOpsPerCommit: 6000, maxBytesPerCommit: 16 * 1024 * 1024 } };
    const dropped = () => Object.assign(new Error("connection dropped"), { code: "unavailable" });
    const routes = {
        "records-info": async () => ({ protocolVersion: 1, features: [], limits: cloud.limits }),
        "records-open": async args => ({ pool: await memory.asyncOpen(args.poolId) }),
        "records-roots": async (args) => {
            if (cloud.isOffline) { throw dropped(); }
            return { rows: await memory.asyncRootRows(args.poolIds) };
        },
        "records-commit": async (args) => {
            const isLookup = args.writes.length === 0 && args.deletes.length === 0;
            if (isLookup && cloud.failsLookups) { throw dropped(); }
            const fate = isLookup ? null : cloud.nextCommit;
            if (!isLookup) { cloud.nextCommit = null; cloud.commits.push(args); }
            if (fate === "lost") { throw dropped(); }
            const answer = await memory.asyncCommit(JSON.parse(JSON.stringify(args)));
            if (answer.status === "refused") { throw Object.assign(new Error(answer.reason), { code: "failed-precondition" }); }
            if (fate === "landed") { throw dropped(); }
            if (cloud.losesAnswerOf === args.poolId) { cloud.losesAnswerOf = null; throw dropped(); }
            return answer;
        }
    };
    cloud.store = g("SvCloudRecordStore").clone().setBackend({ callFunction: (name, args) => routes[name](args) });
    cloud.texts = async (poolId) => {
        const opened = await memory.asyncOpen(poolId);
        return opened.records.filter(r => r.payloadJson.includes("TestUnItem")).map(r => JSON.parse(r.payloadJson).entries.find(e => e[0] === "text")[1]).sort().join(",");
    };
    return cloud;
}

/** A device holding a document of these items, not yet in the cloud. */
async function newDevice (texts) {
    const store = g("SvLocalRecordStore").clone().useMemoryMap();
    store.setOutlivesItsPools(true);
    await store.asyncOpenStore();
    const doc = g("TestUnDoc").clone();
    texts.forEach(text => addItem(doc, text));
    const pool = store.newChildPool(doc.puuid(), null, null);
    await pool.initializeFromRoot(doc);
    return { store, pool, doc, poolId: doc.puuid() };
}

function addItem (doc, text) {
    const item = g("TestUnItem").clone();
    item.setText(text);
    doc.addSubnode(item);
}

/** The page goes away and comes back: only what the local store holds remains. */
function reload (device) {
    device.store.closeLivePool(device.poolId);
    device.pool = device.store.poolForId(device.poolId);
    device.pool.readRootObject();
    device.doc = device.pool.rootObject();
}

/** The commit's answer, or "failed" when it threw. */
async function save (device, cloud, options = { create: { scopeId: "u1" } }) {
    try {
        return await device.pool.asyncCommitToCloud(cloud.store, options);
    } catch (error) {
        return { status: "failed", code: error.code };
    }
}

async function edit (device, change) {
    change(device.doc);
    await device.pool.asyncFlushDirty();
}

/** Another device imports the cloud's copy, edits it and commits. */
async function otherDeviceEdits (cloud, poolId, text) {
    const store = g("SvLocalRecordStore").clone().useMemoryMap();
    store.setOutlivesItsPools(true);
    await store.asyncOpenStore();
    const pool = await store.asyncImportOpenedPool(await cloud.store.asyncOpen(poolId));
    addItem(pool.rootObject(), text);
    await pool.asyncFlushDirty();
    return pool.asyncCommitToCloud(cloud.store);
}

const brief = answer => JSON.stringify({ status: answer.status, version: answer.version });

async function testFirstSave () {
    console.log("\nThe first save lands, the page reloads before its answer, and the user edits");
    const cloud = newCloud();
    const device = await newDevice(["a", "b"]);
    cloud.nextCommit = "landed";
    check((await save(device, cloud)).status === "failed" && await cloud.texts(device.poolId) === "a,b", "the save landed; the device never heard");
    reload(device);
    check(device.pool.rowForPid(device.poolId).version !== 1, "its copy does not know it is in the cloud");
    await edit(device, doc => addItem(doc, "c"));
    cloud.commits.length = 0;
    const answer = await save(device, cloud);
    check(answer.status === "committed" && answer.version === 2, "the next save is taken: " + brief(answer));
    check(await cloud.texts(device.poolId) === "a,b,c", "the cloud has the newer edit: " + await cloud.texts(device.poolId));
    check(device.doc.subnodes().map(n => n.text()).join() === "a,b,c", "and so does the device");
    const last = cloud.commits[cloud.commits.length - 1];
    check(last.baseVersion === 1 && last.writes.length < 6 && !last.writes.some(w => w.payloadJson.includes('"a"')), "sending only what changed since (" + last.writes.length + " writes)");
    check((await save(device, cloud)).status === "unchanged", "then there is nothing left to send");
}

async function testLaterSave () {
    console.log("\nThe same for a later save, with a removal among the newer edits");
    const cloud = newCloud();
    const device = await newDevice(["a", "b"]);
    await save(device, cloud);
    await edit(device, doc => addItem(doc, "c"));
    cloud.nextCommit = "landed";
    await save(device, cloud);
    reload(device);
    await edit(device, doc => doc.removeSubnode(doc.subnodes().find(n => n.text() === "a")));
    await device.pool.promiseCollect();
    const answer = await save(device, cloud);
    check(answer.status === "committed" && answer.version === 3, "the next save is taken: " + brief(answer));
    check(await cloud.texts(device.poolId) === "b,c", "the removed item is gone from the cloud too: " + await cloud.texts(device.poolId));
}

async function testNothingNewer () {
    console.log("\nWith nothing edited since, the unanswered save counts as this one");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    cloud.nextCommit = "landed";
    await save(device, cloud);
    reload(device);
    const answer = await save(device, cloud);
    check(answer.status === "committed" && answer.version === 1 && (await cloud.memory.asyncOpen(device.poolId)).version === 1, "answered as committed, and nothing is written again: " + brief(answer));
    check((await save(device, cloud)).status === "unchanged", "then unchanged");
}

async function testNoReload () {
    console.log("\nA connection that drops and comes back, with no reload; several tries, one of which landed");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    for (const fate of ["lost", "landed", "lost", "lost"]) {
        cloud.nextCommit = fate;
        check((await save(device, cloud)).status === "failed", "a save whose request was " + fate + " fails");
        await edit(device, doc => addItem(doc, "after " + fate));
    }
    const answer = await save(device, cloud);
    check(answer.status === "committed" && answer.version === 2, "the next is taken: " + brief(answer));
    check(await cloud.texts(device.poolId) === "a,after landed,after lost,after lost,after lost", "with every edit: " + await cloud.texts(device.poolId));
}

async function testNeverLanded () {
    console.log("\nA save that never arrived is simply made again");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    cloud.nextCommit = "lost";
    await save(device, cloud);
    reload(device);
    const answer = await save(device, cloud);
    check(answer.status === "committed" && answer.version === 1 && await cloud.texts(device.poolId) === "a", "it lands as version 1: " + brief(answer));
}

async function testOtherDevice () {
    console.log("\nAnother device's edit is still a conflict");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    await save(device, cloud);
    await otherDeviceEdits(cloud, device.poolId, "theirs");
    await edit(device, doc => addItem(doc, "mine"));
    const plain = await save(device, cloud);
    check(plain.status === "conflict" && plain.version === 2 && !!plain.commit, "when all our saves were answered: " + brief(plain));
    cloud.nextCommit = "lost";
    await save(device, cloud);
    check((await save(device, cloud)).status === "conflict", "when one of ours never arrived");
    check(await cloud.texts(device.poolId) === "a,theirs", "and the cloud keeps theirs");

    console.log("\n…also when it came after an unanswered save of ours");
    const cloud2 = newCloud();
    const device2 = await newDevice(["a"]);
    cloud2.nextCommit = "landed";
    await save(device2, cloud2);
    await otherDeviceEdits(cloud2, device2.poolId, "theirs");
    reload(device2);
    await edit(device2, doc => addItem(doc, "mine"));
    const after = await save(device2, cloud2);
    check(after.status === "conflict" && await cloud2.texts(device2.poolId) === "a,theirs", "conflict, and theirs is kept: " + brief(after));
}

async function testCannotAsk () {
    console.log("\nWhen the cloud can't be asked, the save fails rather than calling it another device's");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    cloud.nextCommit = "landed";
    await save(device, cloud);
    reload(device);
    await edit(device, doc => addItem(doc, "b"));
    cloud.failsLookups = true;
    const failed = await save(device, cloud);
    check(failed.status === "failed", "the save fails (" + failed.code + "), and the edit is kept");
    cloud.failsLookups = false;
    reload(device);
    const answer = await save(device, cloud);
    check(answer.status === "committed" && await cloud.texts(device.poolId) === "a,b", "a later save sends it, even after another reload: " + brief(answer));
}

async function testProjection () {
    console.log("\nA document committed with a projection, in one transaction and in two");
    for (const limits of [{ maxOpsPerCommit: 6000, maxBytesPerCommit: 16 * 1024 * 1024 }, { maxOpsPerCommit: 5, maxBytesPerCommit: 16 * 1024 * 1024 }]) {
        const cloud = newCloud();
        cloud.limits = limits;
        const device = await newDevice(["a"]);
        const poolId = "mp1:" + device.poolId;
        const options = { projection: g("SvPoolProjection").clone().setPool(device.pool).setCloudPoolId(poolId).setCreate({ scopeId: "mp1" }) };
        await save(device, cloud, options);
        await edit(device, doc => addItem(doc, "b"));
        cloud.nextCommit = "landed";
        await save(device, cloud, options);
        await edit(device, (doc) => { addItem(doc, "c"); doc.removeSubnode(doc.subnodes().find(n => n.text() === "a")); });
        await device.pool.promiseCollect();
        const answer = await save(device, cloud, options);
        const kind = limits.maxOpsPerCommit > 5 ? "in one" : "in two";
        check(answer.status === "committed" && await cloud.texts(device.poolId) === "b,c", kind + ": the document has every edit: " + brief(answer));
        check(!!answer.projection && await cloud.texts(poolId) === "b,c", kind + ": and so does the projection: " + await cloud.texts(poolId));
    }

    console.log("\nA projection that moved without its host hearing is no conflict for the document");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    const projection = g("SvPoolProjection").clone().setPool(device.pool).setCloudPoolId("mp1:" + device.poolId).setCreate({ scopeId: "mp1" });
    await save(device, cloud, { projection });
    cloud.memory.rootRowForPool("mp1:" + device.poolId).version += 1;
    await edit(device, doc => addItem(doc, "b"));
    const answer = await save(device, cloud, { projection });
    check(answer.status === "committed" && answer.version === 2 && answer.projection.version === 3, "both are taken, each on its own version: " + brief(answer));
    check(await cloud.texts("mp1:" + device.poolId) === "a,b", "with the edit");
}

async function testReplicasAreTold () {
    console.log("\nReplicas are told of a projection version that landed unanswered");
    for (const isPaired of [true, false]) {
        const how = isPaired ? "one transaction" : "two";
        const cloud = newCloud();
        if (!isPaired) { cloud.limits.maxOpsPerCommit = 3; }
        const device = await newDevice(["one"]);
        const newProjection = () => g("SvPoolProjection").clone().setPool(device.pool).setCloudPoolId("mp:" + device.poolId).setCreate({ scopeId: "mp" });
        const options = { create: { scopeId: "u1" }, projection: newProjection() };
        const first = await save(device, cloud, options);
        check(first.projection.version === 1 && first.projection.writes.length > 0, how + ": a plain save names the version and its rows");
        check((await save(device, cloud, options)).projection === undefined, how + ": a save with nothing new names none");
        await edit(device, doc => addItem(doc, "two"));
        cloud.nextCommit = "landed";
        await device.pool.asyncCommitToCloud(cloud.store, options).catch(() => null);
        const again = await save(device, cloud, options);
        check(again.projection && again.projection.version === 2, how + ": the next save names the version nobody was told of, with nothing newer to send: " + JSON.stringify(again.projection && again.projection.version));
        check((await save(device, cloud, options)).projection === undefined, how + ": once");

        const reopened = newProjection().markInSyncWith(await cloud.memory.asyncOpen("mp:" + device.poolId));
        const afterReload = await save(device, cloud, { create: options.create, projection: reopened });
        check(afterReload.projection && afterReload.projection.version === 2 && afterReload.projection.writes === null, how + ": a host that reloaded names the version it finds, without rows");
    }
}

async function testProjectionSentAlone () {
    console.log("\nA projection sent on its own lands, its answer is lost, and an item is removed");
    const cloud = newCloud();
    cloud.limits.maxOpsPerCommit = 3;
    const device = await newDevice(["one", "two"]);
    const projectionId = "mp:" + device.poolId;
    const options = { create: { scopeId: "u1" }, projection: g("SvPoolProjection").clone().setPool(device.pool).setCloudPoolId(projectionId).setCreate({ scopeId: "mp" }) };
    await save(device, cloud, options);
    await edit(device, doc => addItem(doc, "three"));
    cloud.losesAnswerOf = projectionId;
    const during = await save(device, cloud, options);
    check(during.status === "committed" && !during.projection, "the document is saved; its projection is not known to be");
    check(cloud.losesAnswerOf === null && (await cloud.texts(projectionId)) === "one,three,two", "though it landed");
    await edit(device, doc => doc.removeSubnode(doc.subnodes().at(0)));
    await device.pool.promiseCollect();
    const after = await save(device, cloud, options);
    check(after.status === "committed" && !!after.projection, "the next save sends what differs at once");
    check((await cloud.texts(device.poolId)) === "three,two" && (await cloud.texts(projectionId)) === "three,two", "and the removed item is gone from the replicas' copy: " + await cloud.texts(projectionId));
}

async function testOffline () {
    console.log("\nMany saves while offline, after one that landed");
    const cloud = newCloud();
    const device = await newDevice(["one"]);
    await save(device, cloud);
    for (let i = 0; i < 60; i++) {
        await edit(device, doc => addItem(doc, "e" + i));
        cloud.isOffline = i > 20;
        cloud.nextCommit = i === 20 ? "landed" : "lost";
        await device.pool.asyncCommitToCloud(cloud.store, { create: { scopeId: "u1" } }).catch(() => null);
    }
    check(cloud.commits.length === 22, "with no connection the content is not sent again and again: " + cloud.commits.length + " sent");
    check(device.store.unansweredRequestIds(device.poolId, 1).length === 21, "nor are ids kept that cannot have landed");
    cloud.isOffline = false;
    cloud.nextCommit = null;
    check((await save(device, cloud)).status === "committed", "back online, the save is taken");
    check((await cloud.texts(device.poolId)).split(",").length === 61, "with every edit");
}

async function testEditInFlight () {
    console.log("\nAn edit stored while a save was in flight still needs a sync");
    const item = g("SvSyncableJsonGroup").clone();
    item.setLocalLastModified(1000);
    item.didSyncToCloudAsOf(1000);
    check(item.needsCloudSync() === false, "no edit since: in sync");
    const sent = item.localLastModified();
    item.touchLocalModified();
    item.didSyncToCloudAsOf(sent);
    check(item.needsCloudSync() === true && item.existsInCloud(), "an edit since: in the cloud, and behind");
}

async function testNotes () {
    console.log("\nWhat the local store keeps");
    const cloud = newCloud();
    const device = await newDevice(["a"]);
    const settings = () => device.store.kvMap().keysArray().filter(k => k.includes("unansweredCommits")).length;
    cloud.nextCommit = "lost";
    await save(device, cloud);
    check(settings() === 1, "an unanswered commit is noted");
    await save(device, cloud);
    check(settings() === 0, "and forgotten once one is answered");
    for (let i = 0; i < 100; i++) { await device.store.asyncNoteUnansweredCommit("p", { baseVersion: 3, requestId: "r" + i }); }
    const ids = device.store.unansweredRequestIds("p", 3);
    check(ids.length === 40 && ids[0] === "r0" && ids[39] === "r99", "a long time offline keeps the first and the latest, at most 40");
    check(device.store.unansweredRequestIds("p", 4).length === 0, "ids made on another version are not offered");
    await device.store.asyncDeletePool("p");
    check(settings() === 0, "deleting a pool deletes its note");
}

async function main () {
    await boot();
    defineClasses();
    for (const test of [testFirstSave, testLaterSave, testNothingNewer, testNoReload, testNeverLanded, testOtherDevice, testCannotAsk, testProjection, testReplicasAreTold, testProjectionSentAlone, testOffline, testEditInFlight, testNotes]) {
        await test();
    }
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
