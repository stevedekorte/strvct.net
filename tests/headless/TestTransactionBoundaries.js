#!/usr/bin/env node

"use strict";

/**
 * Headless test: what stays out of a transaction, and what a transaction
 * refuses (Plans/Client Transactions, M2). TestTransactions covers the
 * mechanism; this covers its edges against the record store:
 *
 * - a window load inside a transaction is a load: the elements it attaches
 *   stay attached, with their parent, after a rollback; into a collection the
 *   transaction already changed it is refused;
 * - clearing a windowed collection with unloaded elements (rows deleted at
 *   once) is refused;
 * - the pool's leavingWindowedPids and nonEditPids come back with the dirty set;
 * - code run outside (SvTransactionContext.runOutside) keeps its changes and
 *   its queued work through a rollback;
 * - an effect (a request, a shared-promise run, a row delete) is noted, and
 *   with refusesEffects poisons the transaction;
 * - a patch operation may not target a windowed collection or a
 *   non-transactional slot inside a transaction;
 * - a synchronous tool method runs in its target's pool transaction when
 *   toolCallsUseTransactions is on: a throw rolls everything back and says
 *   so; a patch batch inside it that fails rolls the call back and its error
 *   says "ROLLED BACK"; an async method is not wrapped.
 *
 * Usage (from the strvct root):  node tests/headless/TestTransactionBoundaries.js
 */

const path = require("path");
const fs = require("fs");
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
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

function defineClasses () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");
    const SvJsonGroup = SvGlobals.get("SvJsonGroup");

    (class TestTbMessage extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("text", "");
                slot.setSlotType("String");
                slot.setShouldStoreSlot(true);
            }
        }
    }).initThisClass();

    (class TestTbChat extends SvStorableNode {
        initPrototype () {
            this.setShouldStoreSubnodes(true);
            this.setSubnodesAreWindowed(true);
        }
        windowSize () {
            return 2;
        }
    }).initThisClass();

    (class TestTbItem extends SvJsonGroup {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("name", "");
                slot.setSlotType("String");
                slot.setIsInJsonSchema(true);
                slot.setShouldStoreSlot(true);
            }
        }
    }).initThisClass();

    (class TestTbItems extends SvGlobals.get("SvJsonArrayNode") {
        initPrototype () {
            this.setSubnodeClasses([SvGlobals.get("TestTbItem")]);
        }
    }).initThisClass();

    (class TestTbSession extends SvJsonGroup {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("items", null);
                slot.setFinalInitProto(SvGlobals.get("TestTbItems"));
                slot.setIsSubnode(true);
                slot.setIsInJsonSchema(true);
                slot.setSlotType("TestTbItems");
            }
            {
                const slot = this.newSlot("chat", null);
                slot.setSlotType("TestTbChat");
                slot.setShouldStoreSlot(true);
                slot.setFinalInitProto(SvGlobals.get("TestTbChat"));
            }
            {
                const slot = this.newSlot("label", "");
                slot.setSlotType("String");
                slot.setIsInJsonSchema(true);
                slot.setShouldStoreSlot(true);
            }
            {
                const slot = this.newSlot("cache", "");
                slot.setSlotType("String");
                slot.setIsInJsonSchema(true);
                slot.setIsTransactional(false);
            }
        }
        setLabelThenThrow (/*toolCall*/) {
            this.setLabel("half-done");
            throw new Error("the tool failed partway");
        }
        patchThenReport (toolCall) { // the shape of patchClientState: it catches and reports
            try {
                this.applyJsonPatches([
                    { op: "replace", path: "/label", value: "patched" },
                    { op: "add", path: "/items/-", value: { name: "d" } },
                    { op: "replace", path: "/items/9/name", value: "x" } // seen only at apply time: an earlier operation changed the array
                ]);
            } catch (e) {
                toolCall.report(e);
            }
        }
        async asyncSetLabel (/*toolCall*/) {
            this.setLabel("async");
        }
    }).initThisClass();
}

const texts = (chat) => chat.subnodes().map(m => m.text()).join(",");

async function openPool (store) {
    const pool = SvGlobals.get("SvPersistentObjectPool").newShared();
    pool.setName("TestTransactionBoundaries");
    pool.setRecordStore(store);
    await pool.promiseOpen();
    return pool;
}

function attempt (fn) {
    try {
        fn();
        return null;
    } catch (e) {
        return e;
    }
}

/** A stand-in for SvToolCall: the real applyMethodInTransaction and rolledBackError, a recorded report. */
function toolCallStub () {
    const proto = SvGlobals.get("SvToolCall").prototype;
    const stub = { reported: null };
    stub.applyMethodInTransaction = proto.applyMethodInTransaction.bind(stub);
    stub.rolledBackError = proto.rolledBackError.bind(stub);
    stub.report = (e) => SvTransactionContext.runOutside(() => {
        stub.reported = e;
    });
    return stub;
}

async function main () {
    await boot();
    defineClasses();
    // both modes are tested explicitly, starting from the old one (the flags are on by default)
    SvGlobals.get("SvTransactionContext").setPatchesUseTransactions(false);
    SvGlobals.get("SvTransactionContext").setToolCallsUseTransactions(false);
    const SvLocalRecordStore = SvGlobals.get("SvLocalRecordStore");
    const SvSyncScheduler = SvGlobals.get("SvSyncScheduler");
    const TestTbMessage = SvGlobals.get("TestTbMessage");
    const newMessage = (text) => TestTbMessage.clone().setText(text);

    const store = SvLocalRecordStore.clone().useMemoryMap();
    let pool = await openPool(store);
    let session = pool.rootOrIfAbsentFromClosure(() => SvGlobals.get("TestTbSession").clone());
    for (let i = 1; i <= 5; i++) {
        session.chat().addSubnode(newMessage("m" + i));
    }
    session.setLabel("L");
    await pool.commitStoreDirtyObjects();
    await pool.promiseClose();
    store.pools().clear();
    pool = await openPool(store);
    session = pool.rootOrIfAbsentFromClosure(() => {
        throw new Error("root should exist");
    });
    const chat = session.chat();
    check(chat.hasUnloadedSubnodes() && (chat._subnodes === null || chat._subnodes.length === 0), "setup: the chat is stored, nothing loaded");

    console.log("\nA window load inside a transaction is a load, kept through a rollback");
    attempt(() => pool.transaction(() => {
        session.setLabel("changed");
        chat.loadLatestWindow();
        throw new Error("roll back");
    }));
    check(session.label() === "L", "the transaction's own write is undone");
    check(texts(chat) === "m4,m5" && chat.subnodes().every(m => m.parentNode() === chat), "the loaded window stays, every element with its parent (" + texts(chat) + ")");
    check(pool.dirtyObjects().size === 0, "nothing is dirty");

    console.log("\n…and is refused into a collection the transaction already changed");
    const newOne = newMessage("new");
    const refusedLoad = attempt(() => pool.transaction(() => {
        chat.addSubnode(newOne);
        chat.loadOlderWindow(2);
    }));
    check(refusedLoad && /poisoned|loading a window/.test(refusedLoad.message), "the load is refused and the transaction rolls back (" + (refusedLoad && refusedLoad.message) + ")");
    check(texts(chat) === "m4,m5" && newOne.parentNode() === null, "the chat is as it was");

    console.log("\nClearing a windowed collection with unloaded elements is refused");
    const refusedClear = attempt(() => pool.transaction(() => chat.removeAllSubnodes()));
    check(refusedClear !== null, "refused (" + (refusedClear && refusedClear.message) + ")");
    check(store.windowedRowsForNode(pool.poolId(), chat.puuid(), null, null).length === 5, "every row is still stored");
    check(texts(chat) === "m4,m5", "and the loaded elements are back");

    console.log("\nThe pool's own sets come back with the dirty set");
    const leaving = chat.subnodes().last();
    attempt(() => pool.transaction(() => {
        chat.removeSubnode(leaving); // notes it as leaving and schedules its row delete
        SvObjectPool.applyAsNonEdit(() => session.setLabel("from the host")); // a non-edit dirtying
        check(pool.leavingWindowedPids().has(leaving.puuid()) && pool.nonEditPids().has(session.puuid()), "inside: the element is noted as leaving, the label as a non-edit");
        throw new Error("roll back");
    }));
    check(!pool.leavingWindowedPids().has(leaving.puuid()), "leavingWindowedPids is back");
    check(!pool.nonEditPids() || !pool.nonEditPids().has(session.puuid()), "nonEditPids is back");
    check(leaving.parentNode() === chat && texts(chat) === "m4,m5", "the element is back in the chat");
    SvSyncScheduler.shared().fullSyncNow();
    await new Promise(r => setTimeout(r, 30));
    check(store.rowForKey(pool.poolId(), leaving.puuid()) !== undefined && store.rowForKey(pool.poolId(), leaving.puuid()) !== null, "its row was not deleted");

    console.log("\nCode run outside keeps its changes and its queued work");
    const outsider = newMessage("outsider");
    attempt(() => pool.transaction(() => {
        session.setLabel("inside");
        SvTransactionContext.runOutside(() => {
            outsider.setText("written outside");
            outsider.scheduleMethod("didUpdateNode");
        });
        throw new Error("roll back");
    }));
    check(session.label() === "L" && outsider.text() === "written outside", "the inside write is undone, the outside one kept");
    check(SvSyncScheduler.shared().hasScheduledTargetAndMethod(outsider, "didUpdateNode"), "the work queued outside survives the rollback");
    SvSyncScheduler.shared().fullSyncNow();

    console.log("\nEffects are noted, and refused when asked");
    let effects = null;
    pool.transaction(() => {
        session.sharedPromiseNamed("txEffect", () => 1);
        effects = SvTransactionContext.current().effects().slice();
    });
    check(effects.length === 1 && /starting async work/.test(effects[0]), "a shared-promise run inside is noted (" + effects.join("; ") + ")");
    SvTransactionContext.setRefusesEffects(true);
    const refusedEffect = attempt(() => pool.transaction(() => {
        session.setLabel("before the effect");
        pool.asyncDeleteRecordRow("no-such-pid").catch(() => {}); // refused before its first await
    }));
    SvTransactionContext.setRefusesEffects(false);
    check(refusedEffect && /poisoned|deleting a record row/.test(refusedEffect.message) && session.label() === "L", "with refusesEffects a row delete poisons and rolls back");
    let outsideEffects = null;
    pool.transaction(() => {
        SvTransactionContext.runOutside(() => session.inFlightPromiseNamed("txOutside", () => 1));
        outsideEffects = SvTransactionContext.current().effects().length;
    });
    check(outsideEffects === 0, "an effect started outside is not the transaction's");

    console.log("\nA patch inside a transaction may not target what a rollback cannot restore");
    const windowedPatch = attempt(() => pool.transaction(() => session.applyJsonPatches([{ op: "remove", path: "/chat/0" }])));
    check(windowedPatch && /windowed collection/.test(windowedPatch.message), "a windowed collection is refused (" + (windowedPatch && windowedPatch.message.slice(0, 90)) + "…)");
    const cachePatch = attempt(() => pool.transaction(() => session.applyJsonPatches([{ op: "replace", path: "/cache", value: "x" }])));
    check(cachePatch && /not restored by a rollback/.test(cachePatch.message), "a non-transactional slot is refused");
    check(attempt(() => session.applyJsonPatches([{ op: "replace", path: "/cache", value: "x" }])) === null && session.cache() === "x", "outside a transaction the same operation applies, as before");

    console.log("\nA synchronous tool method runs in its target's pool transaction");
    SvTransactionContext.setToolCallsUseTransactions(true);
    let call = toolCallStub();
    const toolError = attempt(() => call.applyMethodInTransaction(session.setLabelThenThrow, session));
    check(toolError && /the tool failed partway/.test(toolError.message) && /Rolled back/.test(toolError.message), "its error says the call was rolled back (" + (toolError && toolError.message) + ")");
    check(session.label() === "L", "and what it changed before the throw is undone");
    call = toolCallStub();
    const poisonedCall = attempt(() => call.applyMethodInTransaction(session.patchThenReport, session));
    check(call.reported && String(call.reported.patchError && call.reported.patchError.stateNote).startsWith("ROLLED BACK"), "a failing patch batch inside reports ROLLED BACK, though the patch flag is off");
    check(session.label() === "L" && session.items().subnodes().length === 0 && poisonedCall !== null, "the whole call rolls back, though the method caught the error");
    call = toolCallStub();
    const asyncResult = call.applyMethodInTransaction(session.asyncSetLabel, session);
    check(asyncResult && typeof asyncResult.then === "function" && !SvTransactionContext.current(), "an async method is not wrapped (no transaction is left open)");
    await asyncResult;
    SvTransactionContext.setToolCallsUseTransactions(false);
    call = toolCallStub();
    attempt(() => call.applyMethodInTransaction(session.setLabelThenThrow, session));
    check(session.label() === "half-done", "with the flag off a throw leaves the change, as before");

    console.log("\nA tool call reports its outcome outside the transaction");
    const toolCallSource = ["SvToolCall.js", "SvToolCall_results.js"].map(name => fs.readFileSync(path.join(strvctRoot, "source/library/services/AiServiceKit/Tools/Calls", name), "utf8")).join("\n"); // the class, and how a call settles
    check(/handleCallSuccess \(resultValue\) \{\s*return SvTransactionContext\.runOutside/.test(toolCallSource), "handleCallSuccess runs outside");
    check(/handleCallError \(e\) \{\s*return SvTransactionContext\.runOutside/.test(toolCallSource), "handleCallError runs outside");
    check(/const result = this\.applyMethodInTransaction\(method, toolTarget\)/.test(toolCallSource), "makeCall runs a synchronous method through applyMethodInTransaction");

    await pool.promiseClose();
}

main().then(() => {
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed === 0 ? 0 : 1);
}).catch((e) => {
    console.error("Test run failed:", e);
    process.exit(1);
});
