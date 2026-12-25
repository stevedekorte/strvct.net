"use strict";

/**
 * The small STRVCT app the browser checks run against (tests/accessibility/fixture),
 * built into a temporary folder and served from this process.
 */

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const strvctRoot = path.join(__dirname, "..", "..");
const fixture = path.join(strvctRoot, "tests", "accessibility", "fixture");
const contentTypes = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml" };

/** A copy of the fixture beside a link to this checkout, so nothing is built into the repo. */
function makeSite () {
    const site = fs.mkdtempSync(path.join(os.tmpdir(), "sv-browser-test-"));
    fs.cpSync(fixture, site, { recursive: true });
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

/** Serves the fixture: { url, close }. close() also removes the temporary folder. */
async function openFixtureSite () {
    const site = makeSite();
    const server = await serve(site);
    return {
        url: "http://127.0.0.1:" + server.address().port + "/",
        close: () => {
            server.close();
            fs.rmSync(site, { recursive: true, force: true });
        }
    };
}

module.exports = { openFixtureSite };
