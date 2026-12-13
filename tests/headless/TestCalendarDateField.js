#!/usr/bin/env node

"use strict";

/**
 * Headless test: the calendar date picker (Plans/Calendar Views, step 5).
 *
 * - a slot names SvCalendarDateField and Slot.newInspectorField makes one;
 * - values: "YYYY-MM-DD" dates that exist (not "2026-02-30"), the summary;
 * - the years window: twelve years around the value, earlier and later
 *   move it by twelve in place, Today picks today;
 * - a year's months and a month's days are built only when opened; a month
 *   starts under the right weekday for a Monday and a Sunday week start;
 *   February in a leap year;
 * - picking down the tree sets the slot; the pick moves between months; a
 *   second tap clears a nullable slot and keeps a non-nullable one;
 * - the short-month helpers: SvDayOfMonthField.dayInMonth under "clamp"
 *   and "skip", SvWeekdayOfMonthField.dayInMonth.
 *
 * Usage (from the strvct root):
 *   node source/boot/index-builder/ImportsIndexer.js   # re-index edited sources
 *   node tests/headless/TestCalendarDateField.js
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

/** Nodes with a date slot that names the field, as an app declares it: one nullable, one not. */
function defineEvents () {
    const SvStorableNode = SvGlobals.get("SvStorableNode");
    const Nullable = (class TestDateEvent extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("playDate", null);
                slot.setSlotType("String");
                slot.setAllowsNullValue(true);
                slot.setFieldInspectorClassName("SvCalendarDateField");
                slot.setCanEditInspection(true);
            }
        }
    }.initThisClass());
    const Required = (class TestRequiredDateEvent extends SvStorableNode {
        initPrototypeSlots () {
            {
                const slot = this.newSlot("playDate", "2026-01-01");
                slot.setSlotType("String");
                slot.setAllowsNullValue(false);
                slot.setFieldInspectorClassName("SvCalendarDateField");
                slot.setCanEditInspection(true);
            }
        }
    }.initThisClass());
    return { Nullable, Required };
}

function fieldFor (event) {
    const field = event.thisPrototype().slotNamed("playDate").newInspectorField();
    field.setTarget(event);
    field.setFirstWeekday("MO");
    field.prepareForFirstAccess();
    return field;
}

const yearOf = (field, year) => field.yearNodes().find(y => y.year() === year);
const monthOf = (field, year, month) => {
    const y = yearOf(field, year);
    y.prepareForFirstAccess();
    const m = y.subnodes()[month - 1];
    m.prepareForFirstAccess();
    return m;
};
const labels = (month) => month.subnodes().map(sn => sn.title().replace("\u00a0", ""));
const pickedValue = (month) => month.subnodes().filter(sn => sn.isPicked()).map(sn => sn.value()).join();
const dayOption = (month, day) => month.subnodes().find(sn => !sn.nodeIsLabelOnly() && sn.title() === String(day));

async function main () {
    await boot();
    const SvCalendarDateField = SvGlobals.get("SvCalendarDateField");
    const SvDayOfMonthField = SvGlobals.get("SvDayOfMonthField");
    const SvWeekdayOfMonthField = SvGlobals.get("SvWeekdayOfMonthField");
    const { Nullable, Required } = defineEvents();

    console.log("Values");
    check(SvCalendarDateField.isCalendarDateValue("2026-12-03"), "2026-12-03 is a date");
    check(!SvCalendarDateField.isCalendarDateValue("2026-02-30") && !SvCalendarDateField.isCalendarDateValue("2026-13-01") && !SvCalendarDateField.isCalendarDateValue("2026-1-5") && !SvCalendarDateField.isCalendarDateValue(20261203), "Feb 30, month 13, unpadded and numbers are not");
    check(SvCalendarDateField.isCalendarDateValue("2024-02-29") && !SvCalendarDateField.isCalendarDateValue("2026-02-29"), "Feb 29 only in a leap year");
    check(SvCalendarDateField.valueForParts(812, 3, 7) === "0812-03-07", "parts pad to YYYY-MM-DD (" + SvCalendarDateField.valueForParts(812, 3, 7) + ")");
    check(SvCalendarDateField.summaryForValue("2026-12-03") === "Thursday, December 3, 2026", "the summary (" + SvCalendarDateField.summaryForValue("2026-12-03") + ")");
    check(SvCalendarDateField.todayValue(new Date(2026, 11, 31, 23, 59)) === "2026-12-31", "today is the local day, not UTC's");
    check(SvCalendarDateField.defaultFirstWeekday("en-US") === "SU" && SvCalendarDateField.defaultFirstWeekday("en-GB") === "MO" && SvCalendarDateField.defaultFirstWeekday("de-DE") === "MO", "the locale's week start: Sunday for en-US, Monday for en-GB and de-DE");

    console.log("\nA slot names the field; the years window");
    const event = Nullable.clone();
    event.setPlayDate("2026-12-03");
    const field = fieldFor(event);
    check(field.thisClass().svType() === "SvCalendarDateField", "the slot's inspector field is an SvCalendarDateField");
    check(field.subtitle() === "Thursday, December 3, 2026", "its subtitle is the picked date");
    const years = field.yearNodes().map(y => y.year());
    check(years.length === 12 && years[0] === 2016 && years[11] === 2027, "the window is 2016–2027 around 2026 (" + years[0] + "–" + years.last() + ")");
    const titles = field.subnodes().map(sn => sn.title());
    check(titles[0] === "Earlier years" && titles[13] === "Later years" && titles[14] === "Today", "earlier years, the twelve, later years, today");
    check(field.subnodes()[0].nodeSpansGridRow() && field.nodeChildrenGridColumnCount() === 3, "three to a row; the buttons fill theirs");
    check(yearOf(field, 2026).subtitle() === "Dec 3" && yearOf(field, 2025).subtitle() === null, "the picked year says where the pick is (Dec 3), the others nothing");
    check(yearOf(field, 2026).subnodes().length === 0, "a year's months are built only when it is opened");
    field.subnodes()[0].applyActionToTarget();
    check(field.yearNodes()[0].year() === 2004, "earlier years moves the window by twelve (" + field.yearNodes()[0].year() + ")");
    field.subnodes().find(sn => sn.title() === "Later years").applyActionToTarget();
    field.subnodes().find(sn => sn.title() === "Later years").applyActionToTarget();
    check(field.yearNodes()[0].year() === 2028, "later years twice moves it forward by 24 (" + field.yearNodes()[0].year() + ")");
    check(event.playDate() === "2026-12-03", "moving the window changes no value");

    console.log("\nA year and a month");
    const field2 = fieldFor(event);
    const year2026 = yearOf(field2, 2026);
    year2026.prepareForFirstAccess();
    check(year2026.subnodes().map(m => m.title()).join() === "Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec", "a year holds its twelve months, by short name");
    check(year2026.subnodes()[11].subtitle() === "3rd" && year2026.subnodes()[10].subtitle() === null, "the picked month says the day (3rd)");
    const dec = monthOf(field2, 2026, 12);
    const decLabels = labels(dec);
    check(decLabels.slice(0, 7).join() === "Mo,Tu,We,Th,Fr,Sa,Su", "Monday first: the header (" + decLabels.slice(0, 7).join() + ")");
    check(decLabels[7] === "" && decLabels[8] === "1", "December 2026 starts on a Tuesday: one blank, then the 1st");
    check(dec.subnodes().slice(0, 8).every(sn => sn.nodeIsLabelOnly()), "the names and blank are labels");
    check(dec.nodeChildrenGridColumnCount() === 7 && dec.nodeChildrenLayout() === "grid", "seven to a row");
    check(pickedValue(dec) === "2026-12-03", "the 3rd is picked");
    check(year2026.subnodes()[10].subnodes().length === 0, "November's days are not built (" + year2026.subnodes()[10].subnodes().length + ")");

    const sundayField = fieldFor(event);
    sundayField.setFirstWeekday("SU");
    const decSunday = monthOf(sundayField, 2026, 12);
    check(labels(decSunday).slice(0, 7).join() === "Su,Mo,Tu,We,Th,Fr,Sa" && labels(decSunday)[7] === "" && labels(decSunday)[8] === "" && labels(decSunday)[9] === "1", "Sunday first: two blanks before Tuesday the 1st");
    const feb2024 = monthOf(sundayField, 2024, 2);
    check(feb2024.subnodes().filter(sn => !sn.nodeIsLabelOnly()).length === 29, "February 2024 has 29 days");
    const feb2026 = monthOf(sundayField, 2026, 2);
    check(feb2026.subnodes().filter(sn => !sn.nodeIsLabelOnly()).length === 28 && labels(feb2026)[7] === "1", "February 2026 has 28, and starts on a Sunday with no blank");

    console.log("\nPicking down the tree");
    const nov = monthOf(field2, 2026, 11);
    dayOption(nov, 20).toggle();
    check(event.playDate() === "2026-11-20", "a tap on November 20 sets the slot (" + event.playDate() + ")");
    check(pickedValue(nov) === "2026-11-20" && pickedValue(dec) === "", "the pick moved from December to November");
    check(year2026.subnodes()[10].subtitle() === "20th" && year2026.subnodes()[11].subtitle() === null && yearOf(field2, 2026).subtitle() === "Nov 20", "the summaries moved too");
    const novCells = nov.subnodes();
    dayOption(nov, 21).toggle();
    check(nov.subnodes().every((sn, i) => sn === novCells[i]), "a pick changes in place: the same cells");
    dayOption(nov, 21).toggle();
    check(event.playDate() === null && pickedValue(nov) === "", "a second tap clears a nullable date");
    check(field2.subtitle() === "No selection", "and the field says so");
    dayOption(nov, 1).toggle();
    nov.subnodes()[0].toggle();
    check(event.playDate() === "2026-11-01", "a weekday name is never picked");

    const required = Required.clone();
    const field3 = fieldFor(required);
    const jan = monthOf(field3, 2026, 1);
    dayOption(jan, 1).toggle();
    check(required.playDate() === "2026-01-01" && pickedValue(jan) === "2026-01-01", "a second tap keeps a date that cannot be cleared");

    console.log("\nA value set behind the field; Today");
    event.setPlayDate("2026-11-05");
    field2.syncFromTarget();
    check(pickedValue(nov) === "2026-11-05", "a change of the slot moves the pick");
    field2.setDate("2026-02-30");
    check(event.playDate() === "2026-11-05", "an impossible date is refused");
    field.pickToday();
    const today = SvCalendarDateField.todayValue();
    const todayYear = Number(today.slice(0, 4));
    check(event.playDate() === today && field.yearNodes().some(y => y.year() === todayYear), "Today picks today and shows its year (" + event.playDate() + ")");

    console.log("\nShort-month helpers");
    check(SvDayOfMonthField.dayInMonth(31, 2026, 4) === 30 && SvDayOfMonthField.dayInMonth(31, 2026, 4, "skip") === null, "the 31st in April: the 30th, or skip");
    check(SvDayOfMonthField.dayInMonth(30, 2026, 2) === 28 && SvDayOfMonthField.dayInMonth(30, 2024, 2) === 29 && SvDayOfMonthField.dayInMonth(29, 2024, 2, "skip") === 29, "the 30th in February: the 28th, the 29th in a leap year");
    check(SvDayOfMonthField.dayInMonth(-1, 2026, 2) === 28 && SvDayOfMonthField.dayInMonth(-1, 2026, 2, "skip") === 28 && SvDayOfMonthField.dayInMonth(-1, 2026, 12) === 31, "the last day is always the last day");
    check(SvDayOfMonthField.dayInMonth(15, 2026, 2, "skip") === 15 && SvDayOfMonthField.dayInMonth(0, 2026, 2) === null, "an ordinary day is itself; 0 is not a day");
    check(SvWeekdayOfMonthField.dayInMonth("1SA", 2026, 12) === 5 && SvWeekdayOfMonthField.dayInMonth("1TU", 2026, 12) === 1, "the 1st Saturday of December 2026 is the 5th; the 1st Tuesday the 1st");
    check(SvWeekdayOfMonthField.dayInMonth("2MO", 2026, 12) === 14 && SvWeekdayOfMonthField.dayInMonth("4SU", 2026, 2) === 22, "the 2nd Monday is the 14th; the 4th Sunday of February 2026 the 22nd");
    check(SvWeekdayOfMonthField.dayInMonth("-1FR", 2026, 12) === 25 && SvWeekdayOfMonthField.dayInMonth("-1TH", 2026, 12) === 31 && SvWeekdayOfMonthField.dayInMonth("-1SA", 2026, 2) === 28, "the last Friday is the 25th, the last Thursday the 31st, the last Saturday of February the 28th");
    check(SvWeekdayOfMonthField.dayInMonth("5SA", 2026, 12) === null, "\"5th\" is not a value, so it is never asked");

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
