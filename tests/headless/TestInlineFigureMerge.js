#!/usr/bin/env node

"use strict";

/**
 * Headless test: a picture placed inside a streaming reply survives the
 * stream. SvChatMessageTile draws an inline figure after sentence k of the
 * reply's value element, and every later chunk is merged into that same
 * element by HTMLElement.mergeFrom, which matches children by position. A
 * figure counted as one of them shifted everything after it, so the next
 * chunk tripped an assert and the rest of the reply stopped updating
 * (strvct #84 review). Figures are marked data-merge-skip and passed over.
 *
 * Runs the real code under jsdom: HtmlElement_textField.js (mergeFrom) and
 * SvChatMessageTile's placeInlineFigure / newInlineFigure / markDisclosure,
 * loaded from their source files against minimal stand-ins for the framework
 * around them. Each chunk is a sync: merge the text so far, place the
 * figure, mark the disclosure.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestInlineFigureMerge.js
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { JSDOM } = require("jsdom");

const strvctRoot = path.join(__dirname, "..", "..");
const sourceOf = (p) => fs.readFileSync(path.join(strvctRoot, p), "utf8");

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

/** A jsdom window with the real mergeFrom installed on HTMLElement. */
function windowWithMerge () {
    const { window } = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only" });
    window.assert = (c, m) => {
        if (!c) {
            throw new Error("assert failed" + (m ? ": " + m : ""));
        }
    };
    // the framework's category install: the category's methods onto the class it extends
    window.Object.initThisCategory = function () {
        const target = Object.getPrototypeOf(this.prototype);
        Object.getOwnPropertyNames(this.prototype).filter((n) => n !== "constructor").forEach((n) => {
            Object.defineProperty(target, n, Object.getOwnPropertyDescriptor(this.prototype, n));
        });
    };
    window.eval(sourceOf("source/library/view/dom/SvDomView/subclasses/browser-only/HtmlElement_textField.js"));
    return window;
}

/** SvChatMessageTile's prototype, from its source, over a stand-in base class. */
function tileProtoIn (window) {
    const context = vm.createContext({ document: window.document, Node: window.Node, console, Map, Set, Array, Math, Promise, String, Number });
    context.SvTextAreaFieldTile = class {
        static initThisClass () {
            context.SvChatMessageTile = this;
            return this;
        }
    };
    vm.runInContext(sourceOf("source/library/node/node_views/browser/stack/SvTile/field_tiles/SvChatMessageTile.js"), context);
    return context.SvChatMessageTile.prototype;
}

/** A tile over a value element: the real methods, with the state they read. */
function tileOver (proto, root) {
    const tile = Object.create(proto);
    let srcs = null;
    tile.inlineFigureSrcs = () => srcs;
    tile.setInlineFigureSrcs = (m) => { srcs = m; return tile; };
    tile.speakableElements = () => Array.from(root.querySelectorAll("sentence"));
    return tile;
}

/** One sync: the text so far merged in, the figure placed, the disclosure marked. */
function sync (window, tile, root, html, figure, disclosedThrough) {
    const remote = window.document.createElement("div");
    remote.innerHTML = html;
    root.mergeFrom(remote);
    tile.placeInlineFigure(root, tile.speakableElements(), figure);
    if (disclosedThrough !== undefined) {
        tile.markDisclosure(root, disclosedThrough);
    }
}

/** The root's markup without the figure: what the merged text alone reads. */
function textMarkup (root) {
    const copy = root.cloneNode(true);
    copy.querySelectorAll("figure").forEach((f) => f.remove());
    copy.querySelectorAll("[data-pd-hidden]").forEach((e) => e.removeAttribute("data-pd-hidden"));
    return copy.innerHTML;
}

const SENTENCES = ["The door groans open.", "Dust falls from the lintel.", "A cold wind carries the smell of ash.", "Something moves in the dark.", "Roll for perception."];

/** The reply's markup after n sentences, the last one cut at `partial` characters. */
function replyUpTo (n, partial) {
    const whole = SENTENCES.slice(0, n).map((s) => "<sentence>" + s + "</sentence>").join(" ");
    const next = partial ? " <sentence>" + SENTENCES[n].slice(0, partial) : "";
    return "<narration>" + whole + next + "</narration>";
}

function figureAfter (window, root, k) {
    const fig = root.querySelector("figure[data-inline-figure]");
    const sentences = Array.from(root.querySelectorAll("sentence"));
    return !!fig && (k < 0 ? sentences[0].previousSibling === fig : sentences[k].nextSibling === fig);
}

(async () => {
    const window = windowWithMerge();
    const proto = tileProtoIn(window);
    const figure = (afterSentence) => ({ key: "pic-1", afterSentence, alt: "the chapel", asyncSrc: null });

    console.log("\nthe stream after a picture is placed mid-reply");
    {
        const root = window.document.createElement("div");
        const tile = tileOver(proto, root);
        let error = null;
        try {
            sync(window, tile, root, replyUpTo(2, 0), figure(0), 1);
            for (let n = 2; n < SENTENCES.length; n++) {
                for (const partial of [6, 14]) {
                    sync(window, tile, root, replyUpTo(n, partial), figure(0), 1);
                }
                sync(window, tile, root, replyUpTo(n + 1, 0), figure(0), 1);
            }
        } catch (e) {
            error = e;
        }
        check(error === null, "every later chunk merges (no assert): " + (error ? error.message : "ok"));
        check(textMarkup(root) === replyUpTo(SENTENCES.length, 0), "the reply reads in full, as streamed");
        check(root.querySelectorAll("figure").length === 1, "one figure, never duplicated");
        check(figureAfter(window, root, 0), "still right after the sentence it was placed after");
        const hidden = Array.from(root.querySelectorAll("sentence")).map((s) => s.hasAttribute("data-pd-hidden"));
        check(hidden.join() === "false,false,true,true,true", "the disclosure still hides what the voice has not reached");
        check(root.querySelector("figure").hasAttribute("data-pd-hidden") === false, "the figure, after a spoken sentence, shows");
    }

    console.log("\nplaced after the last sentence streamed so far, then more arrives");
    {
        const root = window.document.createElement("div");
        const tile = tileOver(proto, root);
        let error = null;
        try {
            sync(window, tile, root, replyUpTo(1, 0), figure(0));
            sync(window, tile, root, replyUpTo(1, 8), figure(0));
            sync(window, tile, root, replyUpTo(3, 0), figure(0));
        } catch (e) {
            error = e;
        }
        check(error === null, "merges: " + (error ? error.message : "ok"));
        check(figureAfter(window, root, 0) && textMarkup(root) === replyUpTo(3, 0), "the new sentences go after the figure, in order");
    }

    console.log("\nbefore the first sentence (afterSentence -1)");
    {
        const root = window.document.createElement("div");
        const tile = tileOver(proto, root);
        let error = null;
        try {
            sync(window, tile, root, replyUpTo(1, 0), figure(-1));
            sync(window, tile, root, replyUpTo(4, 0), figure(-1));
        } catch (e) {
            error = e;
        }
        check(error === null && figureAfter(window, root, -1) && textMarkup(root) === replyUpTo(4, 0), "merges, and it stays first");
    }

    console.log("\na tag cut off at the end of a chunk, then completed");
    {
        const root = window.document.createElement("div");
        const tile = tileOver(proto, root);
        let error = null;
        try {
            sync(window, tile, root, "<sentence>One.</sentence>&lt;sen", figure(0)); // "<sen": a tag not finished yet
            sync(window, tile, root, "<sentence>One.</sentence><sentence>Two.</sentence>", figure(0));
        } catch (e) {
            error = e;
        }
        check(error === null, "merges: " + (error ? error.message : "ok"));
        check(figureAfter(window, root, 0) && textMarkup(root) === "<sentence>One.</sentence><sentence>Two.</sentence>", "the completed tag replaces the cut-off text, the figure still after sentence 0");
    }

    console.log("\nthe tile marks its figures");
    {
        const fig = tileOver(proto, window.document.createElement("div")).newInlineFigure(figure(0));
        check(fig.hasAttribute("data-merge-skip") && fig.isMergeSkipped(), "data-merge-skip: mergeFrom passes over it");
    }

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
