#!/usr/bin/env node

"use strict";

/**
 * Browser check: one touch is one tap.
 *
 * After a touch, a browser also sends mouse events at the same place. A tap on
 * a phone opens a column where the tapped tile was, so those events landed on
 * the new column, and on the empty part of a list they added an item. Gestures
 * now ignore them, so this also checks that nothing needed them.
 *
 * Runs the accessibility fixture in headless Chromium at phone size with touch,
 * then with a mouse. Like test:accessibility, it is not part of `npm test`:
 *   npm run test:touch
 */

const { chromium } = require("playwright");
const { openFixtureSite } = require("./fixtureSite.js");

/** Narrow enough for one of the fixture's columns, so the next one opens over the tile tapped. */
const phone = { viewport: { width: 200, height: 600 }, hasTouch: true };

let pass = 0, fail = 0;

/** The checks of one scenario, printed together when it is done: scenarios run side by side. */
function newScenario (title) {
    const lines = [title];
    return {
        check: (c, m) => {
            if (c) {
                pass++;
            } else {
                fail++;
            }
            lines.push((c ? "  ✓ " : "  ✗ ") + m);
        },
        print: () => console.log(lines.join("\n"))
    };
}

async function runScenario (title, fn) {
    const scenario = newScenario(title);
    try {
        await fn(scenario.check);
    } catch (error) {
        scenario.check(false, "stopped: " + error.message.split("\n")[0]);
    }
    scenario.print();
}

async function openPage (browser, url, options, check) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    page.on("pageerror", error => check(false, "the page threw: " + error.message));
    await page.goto(url);
    await page.locator("#loadingView").waitFor({ state: "detached", timeout: 20000 });
    await page.getByText("Empty", { exact: true }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    return page;
}

/** In the page: how many items the folder with this title holds. */
const countIn = (page, title) => page.evaluate(t =>
    SvApp.shared().model().subnodes().find(node => node.title() === t).subnodeCount(), title);

/** Counts what reaches the page, and the taps the framework completes. */
const watch = (page) => page.evaluate(() => {
    window.seen = { touchend: 0, mousedown: 0, taps: 0, listTaps: 0 };
    ["touchend", "mousedown"].forEach(name => window.addEventListener(name, () => {
        window.seen[name]++;
    }, true));
    const count = (aClass, name) => {
        const complete = aClass.prototype.onTapComplete;
        aClass.prototype.onTapComplete = function (gesture) {
            window.seen[name]++;
            return complete.call(this, gesture);
        };
    };
    count(SvTile, "taps");
    count(SvTilesView, "listTaps");
});

async function testTouch (browser, url, check) {
    const page = await openPage(browser, url, phone, check);
    await watch(page);
    const tile = page.getByText("Empty", { exact: true }).last();
    const box = await tile.boundingBox();
    await tile.tap();
    await page.waitForTimeout(1000);
    const seen = await page.evaluate(() => window.seen);
    check(seen.touchend === 1 && seen.mousedown === 1, "the browser sent a touch and then a mouse event: " + JSON.stringify(seen));
    check(seen.taps === 1 && seen.listTaps === 0, "the tile was tapped once, and no list was");
    check(await countIn(page, "Empty") === 0, "opening an empty list adds nothing to it");

    await page.touchscreen.tap(box.x + 5, box.y + 150);
    await page.waitForTimeout(1000);
    check(await countIn(page, "Empty") === 1, "a tap on its empty part adds one item");
    await page.context().close();
}

/** Taps the fields' tiles twice each: every tap counts once, and a text field takes typing. */
async function testFields (browser, url, options, check) {
    const page = await openPage(browser, url, options, check);
    const press = async (title) => {
        const target = page.getByText(title, { exact: true }).last();
        await (options.hasTouch ? target.tap() : target.click());
        await page.waitForTimeout(700);
    };
    await press("Fields");
    await page.evaluate(() => {
        window.greetings = 0;
        window.fields = SvApp.shared().model().subnodes().find(node => node.title() === "Fields");
        window.fields.doGreet = () => {
            window.greetings++;
        };
    });
    const isMember = () => page.evaluate(() => window.fields.isMember());
    const values = [await isMember()];
    for (let i = 0; i < 2; i++) {
        await press("isMember");
        values.push(await isMember());
    }
    check(values.join() === "true,false,true", "a checkbox changes once per tap: " + values.join(" "));
    await press("Greet");
    await press("Greet");
    check(await page.evaluate(() => window.greetings) === 2, "an action runs once per tap");
    await press("Ada");
    if (!options.hasTouch) {
        await press("Ada"); // the first click selects the tile
    }
    await page.keyboard.type("X");
    await page.waitForTimeout(500);
    const fullName = await page.evaluate(() => window.fields.fullName());
    check(fullName.length === 4 && fullName.includes("X"), "a text field takes typing after a tap: " + fullName);

    // while still editing: the first tap elsewhere ends the editing and counts, once
    const isEditing = () => page.evaluate(() => SvGestureManager.shared().isPaused());
    const wasEditing = [await isEditing()];
    await press("isMember");
    check(await isMember() === false, "the first tap on a checkbox after typing counts, once");
    await press(fullName);
    if (!options.hasTouch) {
        await press(fullName);
    }
    wasEditing.push(await isEditing());
    await press("Greet");
    check(await page.evaluate(() => window.greetings) === 3, "and so does the first tap on an action");
    check(wasEditing.join() === "true,true", "the field was being edited both times: " + wasEditing.join(" "));
    await page.context().close();
}

async function testMouse (browser, url, options, check) {
    const page = await openPage(browser, url, options, check);
    await watch(page);
    await page.getByText("Empty", { exact: true }).last().click();
    await page.waitForTimeout(1000);
    check(await page.evaluate(() => window.seen.taps) === 1, "a click taps the tile once");
    check(await countIn(page, "Empty") === 0, "and adds nothing");
    await page.context().close();
}

async function main () {
    const site = await openFixtureSite();
    const browser = await chromium.launch();
    try {
        const url = site.url;
        const desktop = { viewport: { width: 1400, height: 900 } };
        const laptop = { ...desktop, hasTouch: true };
        await Promise.all([
            runScenario("Touch, phone size", check => testTouch(browser, url, check)),
            runScenario("Fields by touch", check => testFields(browser, url, phone, check)),
            runScenario("Fields by mouse", check => testFields(browser, url, desktop, check)),
            runScenario("Mouse", check => testMouse(browser, url, desktop, check)),
            runScenario("Mouse on a device that also has a touch screen", check => testMouse(browser, url, laptop, check))
        ]);
    } finally {
        await browser.close();
        site.close();
    }
    console.log("\nPassed: " + pass + "  Failed: " + fail);
    process.exitCode = fail === 0 ? 0 : 1;
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
