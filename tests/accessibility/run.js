#!/usr/bin/env node

"use strict";

/**
 * Automated accessibility checks: boots a small STRVCT app (fixture/) in
 * headless Chromium, visits a few states, and checks each in two ways.
 *
 * 1. The outline a screen reader is given (roles, names, states) must match
 *    expected/<state>.yml. This is what notices a lost role or label. After an
 *    intended change, rewrite the files with --update and read the diff.
 * 2. axe-core looks for elements that break an accessibility rule.
 *
 * Not part of `npm test`, which needs no browser. Once, first:
 *   npm install && npx playwright install chromium
 *
 * Usage (from the strvct root):
 *   npm run test:accessibility
 *   npm run test:accessibility -- --verbose   # the offending elements too
 *   npm run test:accessibility -- --update    # accept the outlines as they are now
 *
 * An axe issue is a rule and the kind of view that breaks it ("tabindex:
 * SvTilesView"). One listed in known-issues.json is reported but does not fail
 * the run; a new one fails it, and so does a listed one that no longer happens,
 * so the list can only shrink. axe finds perhaps a third of real problems: this
 * guards against regressions and does not replace listening with a screen
 * reader (docs/Plans/Accessibility Testing & Tuning).
 */

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");
const axePath = require.resolve("axe-core/axe.min.js");

const strvctRoot = path.join(__dirname, "..", "..");
const verbose = process.argv.includes("--verbose");
const updates = process.argv.includes("--update");
const contentTypes = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml" };

/** Each state is reached by tapping these titles, in order, from a fresh load. */
const states = [
    { name: "home", taps: [] },
    { name: "folder", taps: ["Folder"] },
    { name: "leaf", taps: ["Folder", "Two"] },
    { name: "empty", taps: ["Empty"] },
    { name: "fields", taps: ["Fields"] },
    { name: "options", taps: ["Fields", "color"] }
];

/** A copy of the fixture beside a link to this checkout, so nothing is built into the repo. */
function makeSite () {
    const site = fs.mkdtempSync(path.join(os.tmpdir(), "sv-accessibility-"));
    fs.cpSync(path.join(__dirname, "fixture"), site, { recursive: true });
    fs.symlinkSync(strvctRoot, path.join(site, "strvct"), "dir");
    const indexer = "strvct/source/boot/index-builder/ImportsIndexer.js";
    const result = spawnSync(process.execPath, ["--preserve-symlinks", "--preserve-symlinks-main", indexer], { cwd: site, encoding: "utf8" });
    if (result.status !== 0) {
        throw new Error("could not build the fixture's index\n" + result.stdout + result.stderr);
    }
    return site;
}

function serve (site) {
    const server = http.createServer((request, response) => {
        const urlPath = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
        const file = path.join(site, path.normalize(urlPath === "/" ? "/index.html" : urlPath));
        fs.readFile(file, (error, data) => {
            response.writeHead(error ? 404 : 200, { "content-type": contentTypes[path.extname(file)] || "application/octet-stream" });
            response.end(error ? "" : data);
        });
    });
    return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** Runs in the page: axe's violations, with each element's full id (axe shortens ids in its html). */
async function axeViolations () {
    const results = await axe.run(document, { resultTypes: ["violations"], elementRef: true });
    return results.violations.map(({ id, impact, help, nodes }) => ({
        id, impact, help,
        nodes: nodes.map(node => ({ elementId: node.element.id, target: node.target.join(" "), html: node.html, failureSummary: node.failureSummary }))
    }));
}

async function tap (page, title) {
    await page.getByText(title, { exact: true }).last().click();
    await settle(page);
}

/** Columns open and colors fade over a few frames; the pointer is moved off so nothing is hovered. */
async function settle (page) {
    await page.mouse.move(1390, 890);
    await page.waitForTimeout(1000);
}

/** Loads the state in its own browser context (its own storage) and returns its outline and axe's violations. */
async function inspect (browser, url, state) {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.goto(url);
    await page.getByText("Folder", { exact: true }).first().waitFor({ timeout: 20000 });
    await page.locator("#loadingView").waitFor({ state: "detached", timeout: 20000 });
    await settle(page);
    for (const title of state.taps) {
        await tap(page, title);
    }
    await page.addScriptTag({ path: axePath });
    const outline = await page.locator("body").ariaSnapshot() + "\n";
    const violations = await page.evaluate(axeViolations);
    await context.close();
    if (pageErrors.length > 0) {
        throw new Error("the page threw in state '" + state.name + "': " + pageErrors.join("; "));
    }
    return { outline, violations };
}

/** The kind of view an element belongs to, from its id ("view:'SvTile_x'…" or "SvTextView_x"). */
function viewNameFor (node) {
    const match = /^(?:view:')?([A-Za-z]+)/.exec(node.elementId);
    return match ? match[1] : node.target;
}

/** The issues a state shows: a Map of issue name -> { violation, nodes }. */
function issuesIn (violations) {
    const issues = new Map();
    violations.forEach(violation => violation.nodes.forEach(node => {
        const name = violation.id + ": " + viewNameFor(node);
        if (!issues.has(name)) {
            issues.set(name, { violation, nodes: [] });
        }
        issues.get(name).nodes.push(node);
    }));
    return issues;
}

function report (state, issues, known) {
    const names = [...issues.keys()].sort();
    console.log((names.every(name => known.has(name)) ? "✓ " : "✗ ") + state.name);
    names.forEach(name => {
        const { violation, nodes } = issues.get(name);
        console.log("    " + (known.has(name) ? "known " : "NEW   ") + name + " (" + violation.impact + ", " + nodes.length + "): " + violation.help);
        if (verbose || !known.has(name)) {
            nodes.slice(0, 3).forEach(node => console.log("        " + node.html.slice(0, 160) + "\n        " + node.failureSummary.replace(/\s*\n\s*/g, " ")));
        }
    });
}

/** Compares the state's outline with its file (or rewrites the file). Returns whether they match. */
function checkOutline (state, outline) {
    const file = path.join(__dirname, "expected", state.name + ".yml");
    if (updates) {
        fs.writeFileSync(file, outline);
        return true;
    }
    const expected = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    if (expected === outline) {
        return true;
    }
    const was = expected.split("\n"), is = outline.split("\n");
    console.log("✗ " + state.name + ": what a screen reader is given has changed");
    was.filter(line => !is.includes(line)).forEach(line => console.log("    - " + line));
    is.filter(line => !was.includes(line)).forEach(line => console.log("    + " + line));
    return false;
}

async function main () {
    const known = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "known-issues.json"), "utf8")));
    const site = makeSite();
    const server = await serve(site);
    const browser = await chromium.launch();
    try {
        const url = "http://127.0.0.1:" + server.address().port + "/";
        const found = await Promise.all(states.map(state => inspect(browser, url, state)));
        const outlinesMatch = states.map((state, i) => checkOutline(state, found[i].outline)).every(Boolean);
        const issues = found.map(each => issuesIn(each.violations));
        states.forEach((state, i) => report(state, issues[i], known));
        const names = new Set(issues.flatMap(each => [...each.keys()]));
        const added = [...names].filter(name => !known.has(name)).sort();
        const fixed = [...known].filter(name => !names.has(name));
        fixed.forEach(name => console.log("fixed, so remove it from known-issues.json: " + name));
        console.log("\n" + added.length + " new, " + (names.size - added.length) + " known, " + fixed.length + " fixed");
        if (added.length > 0) {
            console.log("new: " + JSON.stringify(added, null, 4));
        }
        process.exitCode = outlinesMatch && added.length + fixed.length === 0 ? 0 : 1;
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(site, { recursive: true, force: true });
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
