"use strict";

/**
 * The records protocol's conformance suite (docs/Persistence/Records
 * Protocol; Plans/Records Server, step 2): the checks a records server must
 * pass for SvCloudRecordStore to sync with it. Node only, no dependencies.
 *
 * It calls the server only through the protocol, `callFunction(name, args)`,
 * as the client does. Who belongs to a scope is the server's business, so a
 * harness sets that up. A harness answers:
 *
 *   name                          what is being tested ("sqlite", "spanner")
 *   async reset ()                empty every pool, receipt and scope
 *   callerAs (uid)                { callFunction (name, args) } for a signed-in
 *                                 caller; uid null for a caller not signed in
 *   async grant (scopeId, uid, access)   "write" (an editor) or "read" (a viewer)
 *   async makePublic (scopeId)    readable by anyone signed in, writable by its editors
 *   homeScopeOf (uid)             the scope of a pool the caller creates with an
 *                                 unscoped id and no create.scopeId
 *
 * Run it with runConformance(harness) (plain Node: prints each check, answers
 * { passed, failed }), or hand conformanceCases() to a test framework, one test
 * per case: `test.each(cases)("%s", (name, run) => run(harness))`.
 */

const assert = require("node:assert");

const ALICE = "alice";
const BOB = "bob";
const STRANGER = "stranger";

// --- building requests ---

let requestCounter = 0;

/** A row a client sends: identity, payload, and placement when given. */
function row (poolId, objectId, payload, extra) {
    return Object.assign({ poolId, objectId, payloadJson: JSON.stringify(payload) }, extra || {});
}

function key (poolId, objectId) {
    return { poolId, objectId };
}

function commitOf (poolId, baseVersion, writes, deletes, extra) {
    return Object.assign({ poolId, baseVersion, requestId: "conformance-" + (++requestCounter), writes, deletes: deletes || [] }, extra || {});
}

// --- checking answers ---

/** Every field of `expected` is in `actual` with an equal value. */
function assertHas (actual, expected, message) {
    assert.ok(actual && typeof actual === "object", (message || "answer") + ": expected an object, got " + JSON.stringify(actual));
    Object.keys(expected).forEach((field) => {
        assert.deepStrictEqual(actual[field], expected[field], (message || "answer") + ": " + field);
    });
}

/** The call is refused with this code. */
async function assertRefused (promise, code, message) {
    let error = null;
    try {
        await promise;
    } catch (e) {
        error = e;
    }
    assert.ok(error, (message || "call") + ": expected a refusal (" + code + "), but it was answered");
    assert.strictEqual(error.code, code, (message || "call") + ": refused with " + error.code + " (" + error.message + "), expected " + code);
}

const ids = (rows) => rows.map(r => r.objectId);
const sorted = (list) => list.slice().sort();

// --- the context each case gets ---

/** Callers by name, and shorthand for the routes. */
function contextFor (harness) {
    const as = (uid) => harness.callerAs(uid);
    const call = (uid, name, args) => as(uid).callFunction(name, args);
    return {
        harness,
        call,
        commit: (c, uid) => call(uid === undefined ? ALICE : uid, "records-commit", c),
        open: async (poolId, uid) => (await call(uid === undefined ? ALICE : uid, "records-open", { poolId })).pool,
        changes: async (poolId, sinceVersion, uid) => (await call(uid === undefined ? ALICE : uid, "records-changes", { poolId, sinceVersion })).changes,
        home: (uid) => harness.homeScopeOf(uid || ALICE)
    };
}

// --- the cases ---

const CASES = [];

function conformanceCase (name, run) {
    CASES.push({ name, run });
}

conformanceCase("records-info names version 1, its features and its commit limits", async (t) => {
    const info = await t.call(ALICE, "records-info", {});
    assert.strictEqual(info.protocolVersion, 1, "protocolVersion");
    assert.ok(Array.isArray(info.features), "features is an array");
    assert.ok(info.limits && Number.isInteger(info.limits.maxOpsPerCommit) && info.limits.maxOpsPerCommit > 0, "limits.maxOpsPerCommit");
    assert.ok(Number.isInteger(info.limits.maxBytesPerCommit) && info.limits.maxBytesPerCommit > 0, "limits.maxBytesPerCommit");
});

conformanceCase("every route refuses a caller who is not signed in", async (t) => {
    for (const [name, args] of [
        ["records-info", {}], ["records-open", { poolId: "p" }], ["records-changes", { poolId: "p", sinceVersion: 0 }],
        ["records-roots", { poolIds: ["p"] }], ["records-children", { parentId: "f" }], ["records-scope-roots", { scopeId: t.home() }],
        ["records-commit", commitOf("p", 0, [row("p", "p", {})])], ["records-delete-pool", { poolId: "p" }]
    ]) {
        await assertRefused(t.call(null, name, args), "unauthenticated", name);
    }
});

conformanceCase("a first commit creates the pool at version 1 in the caller's home scope; open answers the root and the live records", async (t) => {
    const answer = await t.commit(commitOf("camp-1", 0, [row("camp-1", "camp-1", { type: "Campaign" }, { parentId: "lib-1", orderKey: "a" }), row("camp-1", "det", { type: "Details" })]));
    assert.deepStrictEqual(answer, { status: "committed", version: 1 });
    const pool = await t.open("camp-1");
    assertHas(pool, { version: 1, state: "ready", callerCanWrite: true }, "pool");
    assertHas(pool.root, { poolId: "camp-1", objectId: "camp-1", scopeId: t.home(), ownerUid: ALICE, version: 1, state: "ready", modifiedVersion: 1, isDeleted: false, parentId: "lib-1", orderKey: "a", minDeltaVersion: 0, snapshotJson: null, generationId: "1" }, "root");
    assert.deepStrictEqual(JSON.parse(pool.root.payloadJson), { type: "Campaign" }, "root payload");
    assert.strictEqual(pool.records.length, 1, "records exclude the root");
    assertHas(pool.records[0], { poolId: "camp-1", objectId: "det", scopeId: t.home(), ownerUid: null, version: null, state: null, minDeltaVersion: null, modifiedVersion: 1, isDeleted: false, parentId: null, orderKey: null }, "record");
    assert.strictEqual(await t.open("nothing"), null, "a pool that does not exist opens as null");
    assert.strictEqual(await t.changes("nothing", 0), null, "and has no changes");
});

conformanceCase("a commit compares versions; a conflict answers the current version", async (t) => {
    await t.commit(commitOf("p", 0, [row("p", "p", { a: 1 })]));
    assert.deepStrictEqual(await t.commit(commitOf("p", 0, [row("p", "x", { b: 1 })])), { status: "conflict", version: 1 });
    assert.deepStrictEqual(await t.commit(commitOf("p", 1, [row("p", "x", { b: 1 })])), { status: "committed", version: 2 });
    assert.strictEqual((await t.open("p")).records.length, 1, "the conflicting commit wrote nothing");
});

conformanceCase("a retried request gets its first answer and writes nothing again", async (t) => {
    await t.commit(commitOf("p", 0, [row("p", "p", {})]));
    const first = { poolId: "p", baseVersion: 1, requestId: "same-request", writes: [row("p", "x", { b: 1 })], deletes: [] };
    assert.deepStrictEqual(await t.commit(first), { status: "committed", version: 2 });
    assert.deepStrictEqual(await t.commit(Object.assign({}, first, { writes: [row("p", "x", { b: 99 })] })), { status: "committed", version: 2 }, "the retry's answer");
    const pool = await t.open("p");
    assert.deepStrictEqual(JSON.parse(pool.records.find(r => r.objectId === "x").payloadJson), { b: 1 }, "the first write stands");
    assert.strictEqual(pool.version, 2, "the version moved once");
});

conformanceCase("an empty commit with an old request id tells whether that commit landed, and writes nothing", async (t) => {
    await t.commit(commitOf("p", 0, [row("p", "p", {})]));
    const landed = { poolId: "p", baseVersion: 1, requestId: "its-answer-was-lost", writes: [row("p", "x", { b: 1 })], deletes: [] };
    await t.commit(landed);
    const ask = requestId => t.commit({ poolId: "p", baseVersion: 1, requestId, writes: [], deletes: [] });
    assert.deepStrictEqual(await ask("its-answer-was-lost"), { status: "committed", version: 2 }, "one that landed");
    assert.deepStrictEqual(await ask("never-arrived"), { status: "conflict", version: 2 }, "one that did not");
    const pool = await t.open("p");
    assert.strictEqual(pool.version, 2, "asking moved nothing");
    assert.deepStrictEqual(JSON.parse(pool.records.find(r => r.objectId === "x").payloadJson), { b: 1 }, "and wrote nothing");
});

conformanceCase("a root keeps its placement unless a write moves it; a windowed element keeps its own", async (t) => {
    await t.commit(commitOf("s", 0, [row("s", "s", { v: 0 }, { parentId: "folder", orderKey: "k" }), row("s", "m1", { t: 1 }, { parentId: "chat", orderKey: "a0" })]));
    await t.commit(commitOf("s", 1, [row("s", "s", { v: 1 }), row("s", "m1", { t: 1 }, { parentId: "chat", orderKey: "a1" })]));
    const pool = await t.open("s");
    assertHas(pool.root, { parentId: "folder", orderKey: "k" }, "root");
    assertHas(pool.records[0], { parentId: "chat", orderKey: "a1" }, "element");
    await t.commit(commitOf("s", 2, [row("s", "s", { v: 2 }, { parentId: "other", orderKey: "z" }), row("s", "m1", { t: 2 })]));
    const moved = await t.open("s");
    assertHas(moved.root, { parentId: "other", orderKey: "z" }, "a root write that names a place moves it");
    assertHas(moved.records[0], { parentId: null, orderKey: null }, "an element written without a place is unplaced");
});

conformanceCase("deletes are tombstones: gone from open, listed by changes since a version", async (t) => {
    await t.commit(commitOf("p", 0, [row("p", "p", {}), row("p", "x", { v: 1 }), row("p", "gone", {})]));
    await t.commit(commitOf("p", 1, [row("p", "x", { v: 2 }), row("p", "new", {})], [key("p", "gone")]));
    assert.deepStrictEqual(sorted(ids((await t.open("p")).records)), ["new", "x"], "open");
    const changes = await t.changes("p", 1);
    assert.deepStrictEqual(sorted(ids(changes.rows)), ["new", "x"], "changed rows");
    assert.deepStrictEqual(changes.tombstones, [{ poolId: "p", objectId: "gone" }], "tombstones");
    assertHas(changes, { version: 2, reloadRequired: false, callerCanWrite: true }, "changes");
    const none = await t.changes("p", 2);
    assert.deepStrictEqual([none.rows, none.tombstones, none.version], [[], [], 2], "nothing since the current version");
    assert.deepStrictEqual(sorted(ids((await t.changes("p", 0)).rows)), ["new", "p", "x"], "everything since 0, the root included");
});

conformanceCase("refuses what a client may not send", async (t) => {
    await t.commit(commitOf("p", 0, [row("p", "p", {})]));
    for (const column of ["version", "state", "scopeId", "generationId", "minDeltaVersion", "snapshotJson"]) {
        await assertRefused(t.commit(commitOf("p", 1, [row("p", "x", {}, { [column]: "1" })])), "invalid-argument", "a write naming " + column);
    }
    await assertRefused(t.commit(commitOf("p", 1, [row("p", "x", {}, { modifiedVersion: 3 })])), "invalid-argument", "a write naming modifiedVersion");
    await assertRefused(t.commit(commitOf("p", 1, [row("q", "x", {})])), "invalid-argument", "a write for another pool");
    await assertRefused(t.commit(commitOf("p", 1, [], [key("q", "x")])), "invalid-argument", "a delete for another pool");
    await assertRefused(t.commit(commitOf("p", 1, [], [key("p", "p")])), "invalid-argument", "deleting the root record");
    await assertRefused(t.commit(commitOf("p", 1, [row("p", "x", {}, { parentId: "a" })])), "invalid-argument", "a parentId without an orderKey");
    await assertRefused(t.commit(commitOf("p", 1, [Object.assign(row("p", "x", {}), { payloadJson: { not: "a string" } })])), "invalid-argument", "a payload that is not a string");
    await assertRefused(t.commit(commitOf("p", 1, [row("p", "x", {}, { isDeleted: true })])), "invalid-argument", "a tombstone sent as a row");
    await assertRefused(t.commit(commitOf("p", -1, [row("p", "x", {})])), "invalid-argument", "a negative baseVersion");
    await assertRefused(t.commit(Object.assign(commitOf("p", 1, [row("p", "x", {})]), { requestId: "" })), "invalid-argument", "no requestId");
    await assertRefused(t.commit(commitOf("nope", 3, [row("nope", "nope", {})])), "failed-precondition", "a missing pool at a baseVersion above 0");
    await assertRefused(t.commit(commitOf("noroot", 0, [row("noroot", "x", {})])), "invalid-argument", "creating a pool without its root record");
    assert.strictEqual((await t.open("p")).version, 1, "nothing was written");
});

conformanceCase("a commit larger than the limits is refused whole; one at the limit goes", async (t) => {
    const max = (await t.call(ALICE, "records-info", {})).limits.maxOpsPerCommit;
    const rows = (poolId, n) => Array.from({ length: n }, (_, i) => row(poolId, "r" + i, { type: "Text", n: i }));
    await assertRefused(t.commit(commitOf("huge", 0, [row("huge", "huge", {})].concat(rows("huge", max)))), "failed-precondition", (max + 1) + " operations");
    assert.strictEqual(await t.open("huge"), null, "and nothing of it was written");
    assert.deepStrictEqual(await t.commit(commitOf("big", 0, [row("big", "big", {})].concat(rows("big", max - 1)))), { status: "committed", version: 1 }, max + " operations");
    assert.strictEqual((await t.open("big")).records.length, max - 1, "every row of it");
});

conformanceCase("permissions: editors write, viewers read, others neither, and a conflict is not told to them", async (t) => {
    await t.commit(commitOf("p", 0, [row("p", "p", {})]));
    await assertRefused(t.open("p", BOB), "permission-denied", "a stranger's open");
    await assertRefused(t.changes("p", 0, BOB), "permission-denied", "a stranger's changes");
    await assertRefused(t.commit(commitOf("p", 1, [row("p", "x", {})]), BOB), "permission-denied", "a stranger's commit");
    await assertRefused(t.commit(commitOf("p", 0, [row("p", "x", {})]), BOB), "permission-denied", "a stranger's stale commit");
    await t.harness.grant(t.home(), BOB, "read");
    assertHas(await t.open("p", BOB), { version: 1, callerCanWrite: false }, "a viewer's open");
    assert.strictEqual((await t.changes("p", 0, BOB)).callerCanWrite, false, "a viewer's changes");
    await assertRefused(t.commit(commitOf("p", 1, [row("p", "x", {})]), BOB), "permission-denied", "a viewer's commit");
    await t.harness.grant(t.home(), BOB, "write");
    assert.strictEqual((await t.open("p", BOB)).callerCanWrite, true, "an editor's open");
    assert.strictEqual((await t.commit(commitOf("p", 1, [row("p", "x", {})]), BOB)).status, "committed", "an editor's commit");
});

conformanceCase("a public scope is readable by anyone signed in, writable only by its editors", async (t) => {
    await t.harness.grant("pub", ALICE, "write");
    await t.harness.makePublic("pub");
    await t.commit(commitOf("pub:cat", 0, [row("pub:cat", "cat", { type: "Catalog" })]));
    assertHas((await t.open("pub:cat", STRANGER)).root, { scopeId: "pub", objectId: "cat" }, "a stranger's open");
    assert.strictEqual((await t.open("pub:cat", STRANGER)).callerCanWrite, false, "and may not write");
    await assertRefused(t.commit(commitOf("pub:cat", 1, [row("pub:cat", "x", {})]), STRANGER), "permission-denied", "a stranger's commit");
    const listing = await t.call(STRANGER, "records-scope-roots", { scopeId: "pub" });
    assert.deepStrictEqual([ids(listing.rows), listing.callerCanWrite], [["cat"], false], "a stranger's listing");
    assert.strictEqual((await t.call(ALICE, "records-scope-roots", { scopeId: "pub" })).callerCanWrite, true, "an editor's listing");
});

conformanceCase("a scoped pool id is created in its own scope only", async (t) => {
    await t.harness.grant(t.home(BOB), BOB, "write");
    await t.commit(commitOf(t.home() + ":LAZw", 0, [row(t.home() + ":LAZw", "LAZw", { type: "Character" })]));
    await t.commit(commitOf(t.home(BOB) + ":LAZw", 0, [row(t.home(BOB) + ":LAZw", "LAZw", { type: "Character" })]), BOB);
    assertHas((await t.open(t.home() + ":LAZw")).root, { scopeId: t.home(), objectId: "LAZw" }, "the caller's");
    assertHas((await t.open(t.home(BOB) + ":LAZw", BOB)).root, { scopeId: t.home(BOB), objectId: "LAZw" }, "another's, with the same local id");
    await assertRefused(t.commit(commitOf(t.home(BOB) + ":x", 0, [row(t.home(BOB) + ":x", "x", {})])), "permission-denied", "creating in a scope the caller may not write");
    await assertRefused(t.commit(commitOf(t.home() + ":y", 0, [row(t.home() + ":y", "y", {})], [], { create: { scopeId: t.home(BOB) } })), "invalid-argument", "a scoped id with another create.scopeId");
});

conformanceCase("create.scopeId places a new unscoped pool in that scope", async (t) => {
    await t.harness.grant("shared", ALICE, "write");
    await t.commit(commitOf("doc", 0, [row("doc", "doc", {})], [], { create: { scopeId: "shared" } }));
    assertHas((await t.open("doc")).root, { scopeId: "shared" }, "root");
    await assertRefused(t.commit(commitOf("doc2", 0, [row("doc2", "doc2", {})], [], { create: { scopeId: "shared" } }), BOB), "permission-denied", "a caller who may not write that scope");
});

conformanceCase("a paired commit writes both pools at their next versions; a stale projection blocks both", async (t) => {
    await t.harness.grant("mp1", ALICE, "write");
    await t.harness.grant("mp1", BOB, "read");
    const truth = t.home() + ":s1";
    const projection = "mp1:projection";
    const first = { poolId: truth, baseVersion: 0, requestId: "pair-1", writes: [row(truth, "s1", { gm: "secret" })], deletes: [], projection: { poolId: projection, baseVersion: 0, writes: [row(projection, "projection", { seen: true }), row(projection, "npc", {})], deletes: [] } };
    assert.deepStrictEqual(await t.commit(first), { status: "committed", version: 1, projectionVersion: 1 });
    assert.deepStrictEqual(await t.commit(first), { status: "committed", version: 1, projectionVersion: 1 }, "a retry of the pair");
    assertHas((await t.open(projection, BOB)).root, { scopeId: "mp1", ownerUid: ALICE }, "the projection");
    await assertRefused(t.open(truth, BOB), "permission-denied", "a viewer of the projection reading the truth");
    const blocked = { poolId: truth, baseVersion: 1, requestId: "pair-2", writes: [row(truth, "s1", { gm: 2 })], deletes: [], projection: { poolId: projection, baseVersion: 0, writes: [], deletes: [] } };
    assert.deepStrictEqual(await t.commit(blocked), { status: "conflict", version: 1, projectionVersion: 1 }, "a stale projection");
    assert.deepStrictEqual(JSON.parse((await t.open(truth)).root.payloadJson), { gm: "secret" }, "the truth was not written");
    const next = { poolId: truth, baseVersion: 1, requestId: "pair-3", writes: [], deletes: [], projection: { poolId: projection, baseVersion: 1, writes: [], deletes: [key(projection, "npc")] } };
    assert.deepStrictEqual(await t.commit(next), { status: "committed", version: 2, projectionVersion: 2 });
    assert.deepStrictEqual((await t.changes(projection, 1, BOB)).tombstones, [{ poolId: projection, objectId: "npc" }], "the projection's tombstone");
    await assertRefused(t.commit({ poolId: truth, baseVersion: 2, requestId: "pair-4", writes: [], deletes: [], projection: { poolId: truth, baseVersion: 2, writes: [], deletes: [] } }), "invalid-argument", "a projection of the same pool");
});

conformanceCase("records-roots answers the root rows of chosen pools that the caller may read", async (t) => {
    await t.harness.grant(t.home(BOB), BOB, "write");
    await t.commit(commitOf("a", 0, [row("a", "a", { type: "A", entries: [["title", "A"]] }), row("a", "inner", {})]));
    await t.commit(commitOf(t.home(BOB) + ":b", 0, [row(t.home(BOB) + ":b", "b", { type: "B" })]), BOB);
    const rows = (await t.call(ALICE, "records-roots", { poolIds: ["a", t.home(BOB) + ":b", "missing"] })).rows;
    assert.deepStrictEqual(rows.map(r => r.poolId), ["a"], "only the readable, existing pool");
    assertHas(rows[0], { objectId: "a", version: 1, scopeId: t.home(), state: "ready" }, "its root row");
    assert.deepStrictEqual(JSON.parse(rows[0].payloadJson), { type: "A", entries: [["title", "A"]] }, "with its whole payload");
    await assertRefused(t.call(ALICE, "records-roots", { poolIds: Array.from({ length: 101 }, (_, i) => "p" + i) }), "invalid-argument", "more than 100 ids");
});

conformanceCase("records-children answers the rows placed under a node, by (orderKey, objectId), after a cursor", async (t) => {
    for (const [id, orderKey] of [["c", "a"], ["d", "b"], ["a", "b"], ["b", "c"]]) { // ordered by key, not by id
        await t.commit(commitOf(id, 0, [row(id, id, { n: id }, { parentId: "folder", orderKey })]));
    }
    const children = async (args, uid) => ids((await t.call(uid || ALICE, "records-children", Object.assign({ parentId: "folder" }, args))).rows);
    assert.deepStrictEqual(await children({}), ["c", "a", "d", "b"], "by orderKey, then objectId");
    assert.deepStrictEqual(await children({ after: "b", afterObjectId: "a" }), ["d", "b"], "after (b, a)");
    assert.deepStrictEqual(await children({ after: "a" }), ["a", "d", "b"], "after orderKey a");
    assert.deepStrictEqual(await children({ limit: 2 }), ["c", "a"], "a page of 2");
    assert.deepStrictEqual(await children({}, BOB), [], "none that the caller may not read");
});

conformanceCase("records-scope-roots answers a scope's root rows, cut to their row entries, by (parentId, orderKey, objectId) after a cursor", async (t) => {
    const payload = (title) => ({ type: "Doc", entries: [["title", title], ["subtitle", "s"], ["secret", "x"]] });
    await t.commit(commitOf("top", 0, [row("top", "top", payload("Top"))]));
    await t.commit(commitOf("f2", 0, [row("f2", "f2", payload("F2"), { parentId: "top", orderKey: "b" })]));
    await t.commit(commitOf("f1", 0, [row("f1", "f1", payload("F1"), { parentId: "top", orderKey: "a" })]));
    await t.commit(commitOf("f1", 1, [row("f1", "inner", { secret: true })]));
    const listing = await t.call(ALICE, "records-scope-roots", { scopeId: t.home() });
    assert.deepStrictEqual(ids(listing.rows), ["top", "f1", "f2"], "root rows only, unplaced first");
    assert.deepStrictEqual(JSON.parse(listing.rows[1].payloadJson), { type: "Doc", entries: [["title", "F1"], ["subtitle", "s"]] }, "cut to the row entries");
    assert.strictEqual(listing.callerCanWrite, true, "callerCanWrite");
    const after = await t.call(ALICE, "records-scope-roots", { scopeId: t.home(), afterParentId: "top", afterOrderKey: "a", afterObjectId: "f1" });
    assert.deepStrictEqual(ids(after.rows), ["f2"], "after a cursor");
    assert.deepStrictEqual(ids((await t.call(ALICE, "records-scope-roots", { scopeId: t.home(), limit: 1 })).rows), ["top"], "a page of 1");
    await assertRefused(t.call(BOB, "records-scope-roots", { scopeId: t.home() }), "permission-denied", "a caller who may not read the scope");
});

conformanceCase("records-delete-pool removes a pool and the pools placed beneath it", async (t) => {
    await t.commit(commitOf("folderA", 0, [row("folderA", "folderA", {}, { parentId: "top", orderKey: "a" })]));
    await t.commit(commitOf("doc1", 0, [row("doc1", "doc1", {}, { parentId: "folderA", orderKey: "a" }), row("doc1", "x", {})]));
    await t.commit(commitOf("inner", 0, [row("inner", "inner", {}, { parentId: "doc1", orderKey: "a" })]));
    await t.commit(commitOf("keep", 0, [row("keep", "keep", {}, { parentId: "top", orderKey: "b" })]));
    await assertRefused(t.call(BOB, "records-delete-pool", { poolId: "folderA" }), "permission-denied", "a caller who may not write");
    const answer = await t.call(ALICE, "records-delete-pool", { poolId: "folderA" });
    assertHas(answer, { ok: true, deletedRecords: 4 }, "folderA, doc1 and its record, inner");
    for (const gone of ["folderA", "doc1", "inner"]) {
        assert.strictEqual(await t.open(gone), null, gone + " is gone");
    }
    assert.notStrictEqual(await t.open("keep"), null, "a sibling stays");
    assertHas(await t.call(ALICE, "records-delete-pool", { poolId: "folderA" }), { ok: true, deletedRecords: 0 }, "a pool already deleted");
});

// --- running ---

/** The cases, as [name, run (harness)] pairs, for a test framework. */
function conformanceCases () {
    return CASES.map(c => [c.name, (harness) => runCase(harness, c)]);
}

/** One case on a fresh server: reset, the callers' home scopes granted, then the case. */
async function runCase (harness, aCase) {
    await harness.reset();
    await harness.grant(harness.homeScopeOf(ALICE), ALICE, "write");
    await aCase.run(contextFor(harness));
}

/**
 * Runs every case, printing each.
 * @param {Object} harness
 * @param {Object} [options] - { only: a substring of the case names to run, log: a function }
 * @returns {Promise<{passed: number, failed: number}>}
 */
async function runConformance (harness, options = {}) {
    const log = options.log || console.log;
    const cases = CASES.filter(c => !options.only || c.name.includes(options.only));
    let passed = 0;
    let failed = 0;
    log("Records protocol conformance: " + harness.name);
    for (const aCase of cases) {
        try {
            await runCase(harness, aCase);
            passed++;
            log("  ✓ " + aCase.name);
        } catch (error) {
            failed++;
            log("  ✗ " + aCase.name + "\n      " + (error && error.message));
        }
    }
    log(passed + " passed, " + failed + " failed");
    return { passed, failed };
}

module.exports = { conformanceCases, runConformance, callers: { ALICE, BOB, STRANGER } };
