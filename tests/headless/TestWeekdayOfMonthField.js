#!/usr/bin/env node

"use strict";

/**
 * Headless test: the weekday-of-month picker (Plans/Calendar Views, step 4).
 *
 * - a slot names SvWeekdayOfMonthField and Slot.newInspectorField makes one;
 * - its two grids: which (1st … 4th, Last, five to a row) and the weekday
 *   (seven to a row, Monday first unless firstWeekday says otherwise);
 * - a pick in either grid writes the slot's iCalendar BYDAY value ("1SA"),
 *   keeping the other part; a change of the slot moves both picks, with no
 *   rebuild;
 * - the summary ("First Saturday", "Last Friday") and which values are valid.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestWeekdayOfMonthField.js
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

/** A node with a weekdayOfMonth slot that names the field, as an app declares it. */
function defineMonthlyEvent () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");
    return (class TestWeekdayEvent extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("weekdayOfMonth", "1SA");
                slot.setSlotType("String");
                slot.setAllowsNullValue(true);
                slot.setFieldInspectorClassName("SvWeekdayOfMonthField");
                slot.setCanEditInspection(true);
            }
        }
    }.initThisClass());
}

function fieldFor (event) {
    const field = event.thisPrototype().slotNamed("weekdayOfMonth").newInspectorField();
    field.setTarget(event);
    field.prepareForFirstAccess();
    return field;
}

const picked = (picker) => picker.subnodes().filter(sn => sn.isPicked()).map(sn => sn.value()).join();

async function main () {
    await boot();
    const SvWeekdayOfMonthField = SvGlobals.get("SvWeekdayOfMonthField");
    const TestWeekdayEvent = defineMonthlyEvent();

    console.log("A slot names the field");
    const event = TestWeekdayEvent.clone();
    const field = fieldFor(event);
    check(field.svType() === "SvWeekdayOfMonthField", "newInspectorField makes an SvWeekdayOfMonthField");
    check(field.nodeCanNavInto() === true, "it opens to its grids");
    check(field.subtitle() === "First Saturday", "its summary is the slot's value: First Saturday");

    console.log("\nIts two grids");
    const [which, weekday] = field.subnodes();
    check(field.subnodes().length === 2 && which === field.ordinalOptions() && weekday === field.weekdayOptions(), "two grids: which, and the weekday");
    check(which.nodeChildrenLayout() === "grid" && which.nodeChildrenGridColumnCount() === 5, "which: a grid, five to a row");
    check(which.subnodes().map(sn => sn.title()).join() === "1st,2nd,3rd,4th,Last", "cells 1st, 2nd, 3rd, 4th, Last");
    check(which.subnodes().map(sn => sn.value()).join() === "1,2,3,4,-1", "valued 1 to 4 and -1");
    check(weekday.nodeChildrenGridColumnCount() === 7 && weekday.subnodes().length === 7, "the weekday: seven to a row");
    check(weekday.subnodes()[0].title() === "Mon" && weekday.subnodes()[6].value() === "SU", "Mon first by default, Sun (SU) last");
    check(which.nodeChildrenAriaRole() === "listbox" && weekday.nodeChildrenAriaRole() === "listbox", "both are listboxes");
    check(picked(which) === "1" && picked(weekday) === "SA", "the slot's parts are picked");

    console.log("\nPicking writes the slot, keeping the other part");
    const whichCells = which.subnodes().slice();
    const weekdayCells = weekday.subnodes().slice();
    whichCells[4].toggle();
    check(event.weekdayOfMonth() === "-1SA", "picking Last writes -1SA");
    weekdayCells[4].toggle();
    check(event.weekdayOfMonth() === "-1FR", "picking Friday writes -1FR");
    check(field.subtitle() === "Last Friday", "the summary reads Last Friday");
    check(picked(which) === "-1" && picked(weekday) === "FR", "each grid has one pick");

    console.log("\nA change of the slot moves both picks in place");
    event.setWeekdayOfMonth("3TU");
    field.syncFromTarget();
    check(picked(which) === "3" && picked(weekday) === "TU", "3TU picks Third and Tuesday");
    check(which.subnodes().every((c, i) => c === whichCells[i]) && weekday.subnodes().every((c, i) => c === weekdayCells[i]), "the cells are the same objects");

    console.log("\nAn unset value");
    event.setWeekdayOfMonth(null);
    field.syncFromTarget();
    check(field.subtitle() === "No Selection" && picked(which) === "" && picked(weekday) === "", "null: no picks, \"No Selection\"");
    weekdayCells[5].toggle();
    check(event.weekdayOfMonth() === "1SA", "picking a weekday first takes the first ordinal: 1SA");
    event.setWeekdayOfMonth(null);
    field.syncFromTarget();
    whichCells[1].toggle();
    check(event.weekdayOfMonth() === "2MO", "picking an ordinal first takes the first weekday: 2MO");

    console.log("\nThe week can start on Sunday");
    field.setFirstWeekday("SU");
    check(weekday.subnodes().map(sn => sn.value()).join() === "SU,MO,TU,WE,TH,FR,SA", "Sunday first");
    check(picked(weekday) === "MO", "the pick survives the reorder");

    console.log("\nThe summary and valid values");
    const summaries = { "1SA": "First Saturday", "2MO": "Second Monday", "4SU": "Fourth Sunday", "-1FR": "Last Friday" };
    check(Object.entries(summaries).every(([v, s]) => SvWeekdayOfMonthField.summaryForValue(v) === s), "1SA, 2MO, 4SU, -1FR read as First Saturday, Second Monday, Fourth Sunday, Last Friday");
    check(["1MO", "4SU", "-1TH"].every(v => SvWeekdayOfMonthField.isWeekdayOfMonthValue(v)), "1MO, 4SU, -1TH are weekdays of the month");
    check(["5MO", "0SA", "-2FR", "1XX", "SA", "1sa", 1, null].every(v => !SvWeekdayOfMonthField.isWeekdayOfMonthValue(v)), "5MO, 0SA, -2FR, 1XX, SA, 1sa, 1 and null are not");
    check(field.validateValue("5MO") !== null && field.validateValue("2MO") === null && field.validateValue(null) === null, "the field rejects 5MO and accepts 2MO and null");

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
    console.error("Test run failed:", e);
    process.exit(1);
});
