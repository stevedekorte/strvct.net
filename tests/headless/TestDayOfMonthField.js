#!/usr/bin/env node

"use strict";

/**
 * Headless test: the day-of-month picker and the options grid it is built
 * on (Plans/Calendar Views).
 *
 * - a slot names SvDayOfMonthField and Slot.newInspectorField makes one;
 * - its items: 1 to 31 and "Last day" (-1, filling its row), seven to a row,
 *   in a listbox;
 * - a pick writes the slot, and a change of the slot moves the pick, with
 *   the option nodes staying the same objects (no rebuild);
 * - the ordinal summary, the short-month note, and which values are valid;
 * - label items in any options node: shown, never picked, never a value.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestDayOfMonthField.js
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

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

/** A node with a dayOfMonth slot that names the field, as an app declares it. */
function defineMonthlyEvent () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");
    return (class TestMonthlyEvent extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("dayOfMonth", 15);
                slot.setSlotType("Number");
                slot.setFieldInspectorClassName("SvDayOfMonthField");
                slot.setCanEditInspection(true);
            }
        }
    }.initThisClass());
}

function fieldFor (event) {
    const field = event.thisPrototype().slotNamed("dayOfMonth").newInspectorField();
    field.setTarget(event);
    field.prepareForFirstAccess();
    return field;
}

/** A node with a plain `pick` slot, for an options node built by hand. */
function defineHolder () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");
    return (class TestPickHolder extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("pick", null);
                slot.setSlotType("Number");
                slot.setAllowsNullValue(true);
            }
        }
    }.initThisClass());
}

const pickedValues = (field) => field.subnodes().filter(sn => sn.isPicked()).map(sn => sn.value());

async function main () {
    await boot();
    const SvDayOfMonthField = SvGlobals.get("SvDayOfMonthField");
    const TestMonthlyEvent = defineMonthlyEvent();

    console.log("A slot names the field");
    const event = TestMonthlyEvent.clone();
    const field = fieldFor(event);
    check(field.svType() === "SvDayOfMonthField", "newInspectorField makes an SvDayOfMonthField");
    check(field.nodeChildrenLayout() === "grid" && field.nodeChildrenGridColumnCount() === 7, "laid out as a grid, seven to a row");
    check(field.nodeChildrenAriaRole() === "listbox", "its cells are in a listbox");

    console.log("\nIts cells");
    const cells = field.subnodes();
    check(cells.length === 32, "32 cells: the days and the last day");
    check(cells[0].value() === 1 && cells[30].value() === 31, "1 to 31");
    check(cells[31].value() === -1 && cells[31].title() === "Last day", "then \"Last day\", whose value is -1");
    check(cells[31].nodeSpansGridRow() === true && cells.slice(0, 31).every(c => !c.nodeSpansGridRow()), "only the last day fills its row");
    check(cells.every(c => !c.nodeIsLabelOnly()), "every cell can be picked");
    check(pickedValues(field).join() === "15", "the slot's value is picked");

    console.log("\nPicking, and the pick changing in place");
    cells[19].toggle();
    check(event.dayOfMonth() === 20, "picking 20 writes 20 to the slot");
    check(pickedValues(field).join() === "20", "and only 20 is picked");
    check(field.subnodes().every((c, i) => c === cells[i]), "the cells are the same objects");
    event.setDayOfMonth(3);
    field.syncFromTarget();
    check(pickedValues(field).join() === "3", "a change of the slot moves the pick");
    check(field.subnodes().length === 32 && field.subnodes().every((c, i) => c === cells[i]), "still the same objects: nothing was rebuilt");
    event.setDayOfMonth(9);
    field.prepareToAccess();
    check(pickedValues(field).join() === "9", "a value set behind the field's back is picked when the field is next shown");
    cells[31].toggle();
    check(event.dayOfMonth() === -1, "picking \"Last day\" writes -1");
    cells[31].toggle();
    check(event.dayOfMonth() === -1 && cells[31].isPicked(), "picking it again keeps it: the slot cannot be empty (was: null, replaced by the slot's 15)");

    console.log("\nThe summary");
    const ordinals = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 11: "11th", 12: "12th", 13: "13th", 21: "21st", 22: "22nd", 23: "23rd", 31: "31st" };
    check(Object.entries(ordinals).every(([n, s]) => SvDayOfMonthField.summaryForValue(Number(n)) === s), "ordinals: 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 31st");
    check(SvDayOfMonthField.summaryForValue(-1) === "Last day", "-1 reads \"Last day\"");
    check(field.subtitle() === "Last day", "the field's summary is the picked day");
    event.setDayOfMonth(30);
    check(field.subtitle() === "30th", "30th, with no note set");
    field.setShortMonthNote("In shorter months, the last day");
    check(field.subtitle() === "30th\nIn shorter months, the last day", "with the app's note when the day is the 29th to 31st");
    event.setDayOfMonth(28);
    check(field.subtitle() === "28th", "and without it for the 28th");

    console.log("\nValid values");
    check([1, 15, 31, -1].every(v => SvDayOfMonthField.isDayOfMonthValue(v) && field.isValidValue(v)), "1, 15, 31 and -1 are days of the month");
    check([0, 32, -2, 15.5, "15"].every(v => !SvDayOfMonthField.isDayOfMonthValue(v) && !field.isValidValue(v)), "0, 32, -2, 15.5 and \"15\" are not");
    check(SvDayOfMonthField.summaryForValue(0) === null, "a value that is not a day has no ordinal");

    console.log("\nLabel items in any options node");
    const SvOptionsNode = SvGlobals.get("SvOptionsNode");
    const opt = SvOptionsNode.clone();
    opt.setValidItems([
        { label: "Mon", value: "h-mon", isLabelOnly: true },
        { label: "1", value: 1 },
        { label: "2", value: 2 }
    ]);
    const holder = defineHolder().clone();
    opt.setTarget(holder);
    opt.setValueMethod("pick");
    opt.setupSubnodes();
    const [label, one] = opt.subnodes();
    check(label.nodeIsLabelOnly() === true && one.nodeIsLabelOnly() === false, "a label item becomes a label-only option");
    check(opt.computedValidValues().join() === "1,2", "a label is not a valid value");
    check(opt.defaultValue() === 1, "nor the default");
    label.toggle();
    check(label.isPicked() === false && holder.pick() === null, "a label cannot be picked");
    one.toggle();
    check(holder.pick() === 1 && label.isPicked() === false, "an ordinary option still can");
    one.toggle();
    check(holder.pick() === 1 && one.isPicked() === true, "a second click keeps the pick: it never clears a single pick");

    console.log("\n\"No selection\" when the slot can be empty");
    const none = opt.subnodes()[3];
    check(opt.subnodes().length === 4 && none.title() === "No selection" && none.value() === null, "a nullable slot's picker ends with \"No selection\", valued null");
    check(none.nodeSpansGridRow() === true, "which fills the rest of its row in a grid");
    none.toggle();
    check(holder.pick() === null && none.isPicked() === true && one.isPicked() === false, "picking it clears the slot, and it shows as the pick");
    one.toggle();
    check(holder.pick() === 1 && none.isPicked() === false, "picking a value again unpicks it");
    check(field.subnodes().every(c => c.value() !== null), "a slot that cannot be empty has no \"No selection\" (the day of month)");

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
    console.error("Test run failed:", e);
    process.exit(1);
});
