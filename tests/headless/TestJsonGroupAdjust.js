#!/usr/bin/env node

"use strict";

/**
 * Headless test: the `adjust` object message every JSON group answers
 * (SvJsonGroup_adjust), the sibling-slot maximum it clamps to
 * (Slot.setMaximumSlotName / numberBoundsOn), and how the dispatcher lists a
 * message that several exposed types inherit from a shared base (once, in
 * the base's own block).
 *
 * Covers: a change within the limits; one past the minimum, the maximum and
 * a sibling slot's maximum, answered as `unapplied`; a declared maximum
 * lower than the sibling's; an unbounded field; a field reached by a path
 * from an outer group; refusals for an unknown field, a non-number field, a
 * field outside the JSON schema, a path that leads nowhere and an empty
 * field; the args check (both parameters required, no others); the
 * protocol listing with one and with two exposed types.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestJsonGroupAdjust.js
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
    for (const rel of ["SvGlobals.js", "SvPlatform.js", "StrvctFile.js", "SvBootLoader.js"]) {
        await bootFile(path.join("source/boot", rel));
    }
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

function numberSlot (proto, name, value) {
    const slot = proto.newSlot(name, value);
    slot.setSlotType("Number");
    slot.setIsInJsonSchema(true);
    return slot;
}

function defineClasses () {
    const SvJsonGroup = SvGlobals.get("SvJsonGroup");

    (class TestAdjVitals extends SvJsonGroup {
        initPrototypeSlots () {
            {
                numberSlot(this, "maxPoints", 20).setMinimum(0);
            }
            {
                const slot = numberSlot(this, "currentPoints", 10);
                slot.setMinimum(0);
                slot.setMaximumSlotName("maxPoints");
            }
            {
                const slot = numberSlot(this, "cappedPoints", 5);
                slot.setMaximum(8); // lower than the sibling maximum below
                slot.setMaximumSlotName("maxPoints");
            }
            {
                numberSlot(this, "drift", 0); // unbounded
            }
            {
                const slot = this.newSlot("label", "x");
                slot.setSlotType("String");
                slot.setIsInJsonSchema(true);
            }
            {
                const slot = this.newSlot("secret", 3); // a number the AI never sees
                slot.setSlotType("Number");
            }
        }
    }).initThisClass();

    (class TestAdjBody extends SvJsonGroup {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("vitals", null);
                slot.setFinalInitProto(SvGlobals.get("TestAdjVitals"));
                slot.setIsSubnode(true);
                slot.setIsInJsonSchema(true);
                slot.setSlotType("TestAdjVitals");
            }
        }

        initPrototype () {
            const m = this.methodNamed("wave");
            m.setCallableBy(["ai"]);
            m.setDescription("Waves.");
            m.setReturnTypes(["object"]);
        }

        wave () {
            return { did: "waved" };
        }
    }).initThisClass();
}

function refusalOf (fn) {
    try {
        fn();
        return null;
    } catch (error) {
        return error.message;
    }
}

function checkChanges () {
    console.log("\nChanges within and past the limits");
    const vitals = SvGlobals.get("TestAdjVitals").clone();
    let r = vitals.adjust({ field: "currentPoints", by: -7 });
    check(vitals.currentPoints() === 3 && r.before === 10 && r.after === 3 && r.applied === -7 && r.unapplied === 0, "10 by -7 is 3, all applied (" + r.did + ")");
    r = vitals.adjust({ field: "currentPoints", by: -5 });
    check(vitals.currentPoints() === 0 && r.applied === -3 && r.unapplied === -2, "3 by -5 stops at the minimum 0, -2 unapplied (" + r.did + ")");
    check(r.facts.some(f => f.includes("minimum 0")), "…and a fact names the minimum (" + r.facts.join(" | ") + ")");
    r = vitals.adjust({ field: "currentPoints", by: 100 });
    check(vitals.currentPoints() === 20 && r.unapplied === 80, "0 by +100 stops at the sibling maxPoints 20, 80 unapplied");
    check(r.facts.some(f => f.includes("maximum 20")), "…and a fact names the maximum");
    vitals.setMaxPoints(15);
    r = vitals.adjust({ field: "currentPoints", by: 0 });
    check(r.after === 15 && vitals.currentPoints() === 15, "a lowered sibling maximum clamps the next change (20 by 0 is 15)");
    r = vitals.adjust({ field: "cappedPoints", by: 10 });
    check(r.after === 8, "a declared maximum lower than the sibling's wins (5 by +10 is 8)");
    r = vitals.adjust({ field: "drift", by: -50 });
    check(r.after === -50 && r.unapplied === 0, "an unbounded field takes any change");
}

function checkPathsAndRefusals () {
    console.log("\nA field by path, and refusals");
    const body = SvGlobals.get("TestAdjBody").clone();
    const r = body.adjust({ field: "vitals/currentPoints", by: -4 });
    check(body.vitals().currentPoints() === 6 && r.after === 6, "a path from the outer group reaches the inner field");
    check(String(refusalOf(() => body.adjust({ field: "vitals/nope", by: 1 }))).includes("its number fields: maxPoints, currentPoints, cappedPoints, drift"), "an unknown field is refused, listing the number fields");
    check(String(refusalOf(() => body.adjust({ field: "vitals/label", by: 1 }))).includes("'label' is not a number field"), "a string field is refused");
    check(String(refusalOf(() => body.adjust({ field: "vitals/secret", by: 1 }))).includes("'secret' is not a number field"), "a number outside the JSON schema is refused");
    check(refusalOf(() => body.adjust({ field: "nowhere/currentPoints", by: 1 })) !== null, "a path that leads nowhere is refused");
    check(String(refusalOf(() => body.adjust({ field: "/", by: 1 }))).includes("'field' is empty"), "an empty field is refused");
    check(body.vitals().currentPoints() === 6, "…and no refusal wrote anything");
}

function checkDispatcher () {
    console.log("\nThe dispatcher");
    const Dispatcher = SvGlobals.get("SvObjectMessageDispatcher");
    const Body = SvGlobals.get("TestAdjBody");
    const Vitals = SvGlobals.get("TestAdjVitals");
    check(Dispatcher.messageMethodNamesOf(Vitals).includes("adjust"), "every JSON group answers adjust");
    const vitals = Vitals.clone();
    const dispatcher = Dispatcher.clone().setRoot(vitals);
    check(dispatcher.argsRefusal(vitals, { method: "adjust", args: { field: "drift" } }) !== null, "a missing 'by' is refused");
    check(dispatcher.argsRefusal(vitals, { method: "adjust", args: { field: "drift", by: 1, amount: 2 } }) !== null, "an undeclared argument is refused");
    check(dispatcher.argsRefusal(vitals, { method: "adjust", args: { field: "drift", by: 1 } }) === null, "field and by pass");

    const one = Dispatcher.clone().setExposedClasses([Body]).protocolsPrompt();
    check(one.includes("Targets of type \"TestAdjBody\"") && one.includes("\"adjust\"") && !one.includes("extends it"), "with one exposed type, adjust is listed under it");
    const two = Dispatcher.clone().setExposedClasses([Body, Vitals]).protocolsPrompt();
    const count = two.split("- \"adjust\"").length - 1;
    check(count === 1, "with two exposed types, adjust is listed once (" + count + ")");
    check(two.includes("Targets of type \"SvJsonGroup\" or any type that extends it (TestAdjBody, TestAdjVitals"), "…in SvJsonGroup's own block, naming the exposed types that extend it");
    check(two.includes("Targets of type \"TestAdjBody\":\n- \"wave\""), "…and a type's own messages stay under it");
    check(!two.includes("Targets of type \"TestAdjVitals\""), "…and a type left with no messages of its own gets no block");
    check(Dispatcher.clone().protocolOf(Vitals).includes("\"adjust\""), "a refusal's protocol (protocolOf, no omissions) still lists inherited messages");
}

async function main () {
    await boot();
    defineClasses();
    checkChanges();
    checkPathsAndRefusals();
    checkDispatcher();
}

main().then(() => {
    console.log("\n" + passed + " passed, " + failed + " failed");
    process.exit(failed === 0 ? 0 : 1);
}).catch((e) => { console.error("Test run failed:", e); process.exit(1); });
