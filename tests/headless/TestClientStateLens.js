#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvClientStateLens — LOD-projected client-state serialization.
 *
 * Builds a session-shaped tree (root group with array children, nested
 * "locations with sublocations" mirroring the campaign shape) and checks:
 *   - no-lens serializeToJson is untouched (full dump identical)
 *   - handle / summary / full / omit emission shapes
 *   - expand-by-id (under: jsonId, depth) with depth bounding
 *   - MAX-LOD: a full target inside a summary/handle region stays full
 *   - ancestor auto-inclusion (self-locating results, "+N more" counts)
 *   - lens ref errors are self-describing
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js
 *   node tests/headless/TestClientStateLens.js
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

// --- tree builder -----------------------------------------------------------

function buildTree () {
    const SvJsonGroup = SvGlobals.get("SvJsonGroup");
    const SvJsonArrayNode = SvGlobals.get("SvJsonArrayNode");

    // shouldStoreSubnodes groups use child titles as keys — lets us build a
    // session-shaped tree headlessly without defining slot classes.
    const group = (title, jsonId) => {
        const g = SvJsonGroup.clone();
        g.setShouldStoreSubnodes(true);
        g.setTitle(title);
        if (jsonId) { g.setJsonId(jsonId); }
        return g;
    };
    const arr = (title, jsonId) => {
        const a = SvJsonArrayNode.clone();
        a.setTitle(title);
        if (jsonId) { a.setJsonId(jsonId); }
        return a;
    };

    // root (session)
    //   party         [ aria, bron ]
    //   campaign      { locations: [ crypt { sublocations: [ hall, tomb ] } ] }
    //   npcs          [ goblin1, goblin2, goblin3 ]
    const root = group("session", "sess-1");

    const party = arr("party", "party-1");
    const aria = group("aria", "pc-aria");
    const bron = group("bron", "pc-bron");
    party.addSubnode(aria);
    party.addSubnode(bron);

    const campaign = group("campaign", "camp-1");
    const locations = arr("locations", "locs-1");
    const crypt = group("crypt", "loc-crypt");
    const sublocations = arr("sublocations", "sublocs-1");
    const hall = group("hall", "loc-hall");
    const tomb = group("tomb", "loc-tomb");
    sublocations.addSubnode(hall);
    sublocations.addSubnode(tomb);
    crypt.addSubnode(sublocations);
    locations.addSubnode(crypt);
    campaign.addSubnode(locations);

    const npcs = arr("npcs", "npcs-1");
    ["npc-g1", "npc-g2", "npc-g3"].forEach((id, i) => {
        npcs.addSubnode(group("goblin" + (i + 1), id));
    });

    root.addSubnode(party);
    root.addSubnode(campaign);
    root.addSubnode(npcs);

    return { root, crypt, tomb, npcs, aria };
}

// --- tests -------------------------------------------------------------------

function testLens () {
    const SvClientStateLens = SvGlobals.get("SvClientStateLens");
    check(!!SvClientStateLens, "SvClientStateLens class loaded");

    const { root, tomb } = buildTree();

    console.log("\nNo-lens dump is unchanged");
    const fullDump = root.serializeToJson(null, []);
    check(fullDump.party.length === 2 && fullDump.npcs.length === 3, "plain serializeToJson emits everything");
    check(fullDump.campaign.locations[0].sublocations.length === 2, "nested locations fully present");
    check(fullDump._lod === undefined, "no _lod markers without a lens");

    console.log("\nFloor lens: party full, campaign summary, rest handles");
    const floor = SvClientStateLens.fromJson({
        select: [
            { nodes: ["/"], lod: "summary" },
            { nodes: ["/party"], lod: "full" },
            { nodes: ["/campaign"], lod: "summary" }
        ],
        default: "handle"
    }, root);
    const view = root.serializeWithLens(floor, "omit", 0);
    check(Array.isArray(view.party) && view.party.length === 2 && typeof view.party[0] === "object" && view.party[0]._lod === undefined,
        "party @ full: real array, members not abridged");
    check(view.campaign._lod === "summary", "campaign @ summary carries _lod marker");
    check(view.campaign.locations && view.campaign.locations._lod === "handle" && view.campaign.locations.count === 1,
        "campaign's locations child is a handle with count");
    check(view.npcs && view.npcs._lod === "handle" && view.npcs.count === 3,
        "npcs @ default handle with count 3");

    console.log("\nExpand-by-id with depth bound");
    const expand = SvClientStateLens.fromJson({
        select: [{ under: "loc-crypt", lod: "full", depth: 1 }],
        default: "omit"
    }, root);
    const view2 = root.serializeWithLens(expand, "omit", 0);
    check(view2.jsonId === "sess-1" && view2._lod === "handle", "root emits as ancestor carrier (self-locating)");
    check(view2.campaign && view2.campaign.locations, "ancestor path campaign→locations present");
    const cryptOut = Array.isArray(view2.campaign.locations) ? view2.campaign.locations[0] : null;
    check(cryptOut && cryptOut.sublocations && cryptOut.sublocations._lod === undefined,
        "crypt expanded: sublocations present as content");
    const subs = cryptOut ? cryptOut.sublocations : [];
    check(Array.isArray(subs) && subs.length === 2 && subs[0]._lod === "handle",
        "depth 1: sublocation children emitted as handles");
    check(view2.party === undefined && view2.npcs === undefined,
        "default omit: unrelated branches absent");

    console.log("\nMAX-LOD: full target inside handle region; array carrier counts");
    const mixed = SvClientStateLens.fromJson({
        select: [{ nodes: ["loc-tomb"], lod: "full" }],
        default: "omit"
    }, root);
    const view3 = root.serializeWithLens(mixed, "omit", 0);
    const locsOut = view3.campaign.locations;
    check(Array.isArray(locsOut), "ancestor array emits as array of on-path children");
    const cryptCarrier = locsOut[0];
    check(cryptCarrier && cryptCarrier._lod === "handle" && Array.isArray(cryptCarrier.sublocations),
        "crypt is a carrier handle holding the on-path sublocations");
    const subsOut = cryptCarrier.sublocations;
    const tombOut = subsOut.find(x => typeof x === "object");
    check(subsOut.some(x => typeof x === "string" && x.startsWith("+1 more")),
        "pruned sibling (hall) shows as '+1 more' count, not silence");
    check(tombOut !== undefined && tombOut._lod === undefined, "tomb itself is full (MAX-LOD beats the omit region)");
    check(tomb.jsonId() === "loc-tomb", "sanity: tomb id");

    console.log("\nExplicit handle directive on a collection lists every child (no '+N more')");
    // GM bug report 2026-09-02: a collection that was both an explicit handle
    // target and an ancestor of a raised child took the carrier path and
    // pruned all sibling handles, forcing index-guessing. An explicit handle
    // directive is a navigation skeleton: every child's handle line renders,
    // raised children still render raised.
    const listing = SvClientStateLens.fromJson({
        select: [
            { under: "sublocs-1", lod: "handle", depth: 1 },
            { nodes: ["loc-tomb"], lod: "full" }
        ],
        default: "omit"
    }, root);
    const view3b = root.serializeWithLens(listing, "omit", 0);
    const subsListed = view3b.campaign.locations[0].sublocations;
    check(Array.isArray(subsListed) && subsListed.length === 2, "both children render — nothing pruned");
    check(!subsListed.some(x => typeof x === "string"), "no '+N more' marker under an explicit handle directive");
    const hallLine = subsListed.find(x => x.jsonId === "loc-hall");
    check(hallLine !== undefined && hallLine._lod === "handle", "unraised sibling renders as a handle line with its jsonId");
    // Full emission carries no _lod marker (and an empty fixture group dumps
    // as {}), so the raised child is the non-handle entry.
    const tombListed = subsListed.find(x => x._lod === undefined);
    check(tombListed !== undefined, "raised sibling still renders full (MAX-LOD), not as a handle line");

    console.log("\nSummary depth propagation (session-start lens shape)");
    const breadth = SvClientStateLens.fromJson({
        select: [{ under: "/campaign/locations", lod: "summary", depth: 2 }],
        default: "omit"
    }, root);
    const view4 = root.serializeWithLens(breadth, "omit", 0);
    const locs4 = view4.campaign.locations;
    check(Array.isArray(locs4), "locations scope root emits as array");
    const crypt4 = locs4[0];
    check(crypt4 && crypt4._lod === "summary", "level-1 location is a summary, not a handle (depth propagates)");
    check(Array.isArray(crypt4.sublocations) && crypt4.sublocations.length === 2 && crypt4.sublocations[0]._lod === "handle",
        "level-2 sublocations listed as handles with titles (scene-pickable)");

    console.log("\nAncestors via topology, not parentNode (app slot-shape regression)");
    // In the real app, slot-held values don't reliably chain parentNode()
    // back to the session root — a parentNode-based ancestor closure
    // silently returned a bare root handle for deep targets. Break the
    // chain deliberately and confirm the topology-based closure still works.
    const t2 = buildTree();
    const campaign2 = t2.root.descendantWithJsonId("camp-1");
    campaign2._parentNode = null; // sever the UI/ownership chain
    const deep = SvClientStateLens.fromJson({
        select: [{ nodes: ["loc-tomb"], lod: "full" }],
        default: "handle"
    }, t2.root);
    const view5 = t2.root.serializeWithLens(deep, "omit", 0);
    check(view5.campaign !== undefined && typeof view5.campaign === "object",
        "root still carries the campaign branch with a severed parentNode chain");
    const locs5 = view5.campaign.locations;
    check(Array.isArray(locs5) && locs5[0] && Array.isArray(locs5[0].sublocations),
        "carrier chain reaches through locations to sublocations");
    check(locs5[0].sublocations.some(x => typeof x === "object" && x._lod === undefined),
        "deep target emitted at full through the carrier chain");

    console.log("\nComputed summary extras (lensSummaryExtraEntries)");
    const t3 = buildTree();
    const crypt3 = t3.root.descendantWithJsonId("loc-crypt");
    crypt3.lensSummaryExtraEntries = function () {
        return [["vitals", "computed at-a-glance line"], ["sublocations", "MUST NOT SHADOW"]];
    };
    const extrasSummary = SvClientStateLens.fromJson({
        select: [{ nodes: ["loc-crypt"], lod: "summary" }],
        default: "omit"
    }, t3.root);
    const view6 = t3.root.serializeWithLens(extrasSummary, "omit", 0);
    const crypt6 = view6.campaign.locations[0];
    check(crypt6 && crypt6.vitals === "computed at-a-glance line",
        "summary emission carries the computed extra entry");
    check(crypt6.sublocations !== "MUST NOT SHADOW" && typeof crypt6.sublocations === "object",
        "an extra whose key matches a real emitted child does not shadow it");
    const extrasFull = SvClientStateLens.fromJson({
        select: [{ nodes: ["loc-crypt"], lod: "full" }],
        default: "omit"
    }, t3.root);
    const view7 = t3.root.serializeWithLens(extrasFull, "omit", 0);
    const crypt7 = view7.campaign.locations[0];
    check(crypt7 && crypt7.vitals === undefined,
        "full emission does not carry summary extras (real data is already there)");

    console.log("\nLens errors are self-describing");
    let err = null;
    try {
        SvClientStateLens.fromJson({ select: [{ nodes: ["no-such-id"], lod: "full" }], default: "omit" }, root);
    } catch (e) { err = e; }
    check(err !== null && err.message.includes("no-such-id"), "unknown jsonId names the bad ref");
    err = null;
    try {
        SvClientStateLens.fromJson({ select: [{ nodes: ["/party"], lod: "gigantic" }] }, root);
    } catch (e) { err = e; }
    check(err !== null && err.message.includes("gigantic"), "invalid lod names the bad value");
}

function testSharedTreeIndex () {
    console.log("\nA tree index shared by the lenses of one render");
    const SvClientStateLens = SvGlobals.get("SvClientStateLens"), SvJsonTreeIndex = SvGlobals.get("SvJsonTreeIndex");
    const { root, crypt, tomb, npcs, aria } = buildTree();
    const index = SvJsonTreeIndex.forRoot(root);
    const lensJson = { select: [{ nodes: ["loc-tomb", "pc-aria"], lod: "full" }, { under: "npcs-1", lod: "summary", depth: 1 }], default: "omit" };
    const viewWith = (i) => JSON.stringify(root.serializeWithLens(SvClientStateLens.fromJson(lensJson, root, i), "omit", 0));
    const own = viewWith(undefined);
    check(viewWith(index) === own && viewWith(index) === own, "lenses that share one give the same view as a lens with its own");
    const ids = ["sess-1", "party-1", "pc-aria", "loc-crypt", "loc-tomb", "npc-g3", "no-such-id"];
    check(ids.every(id => index.nodeWithJsonId(id) === root.descendantWithJsonId(id)), "it finds what descendantWithJsonId finds, and nothing for an unknown id");
    check(index.parentOf(aria).jsonId() === "party-1" && index.parentOf(root) === undefined, "it knows a node's parent, and that the root has none");
    npcs.subnodes().last().setJsonId("loc-crypt");
    check(SvJsonTreeIndex.forRoot(root).nodeWithJsonId("loc-crypt") === root.descendantWithJsonId("loc-crypt"), "of two nodes with one id, the same one is found");
    crypt.setJsonId("loc-renamed");
    const later = SvJsonTreeIndex.forRoot(root);
    check(later.nodeWithJsonId("loc-renamed") === crypt, "a new index has a change made since");
    let error = null;
    try { SvClientStateLens.fromJson(lensJson, tomb, later); } catch (e) { error = e; }
    check(error !== null && error.message.includes("another root"), "an index of another root is refused");
}

(async () => {
    await boot();
    testLens();
    testSharedTreeIndex();
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
    console.error("Test run failed to boot:", e);
    process.exit(1);
});
