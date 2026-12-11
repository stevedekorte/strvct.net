#!/usr/bin/env node

"use strict";

/**
 * Headless test: SvChatScroller, the one owner of a chat list's scroll
 * position, against a fake layout (tiles stacked top to bottom, a spacer, the
 * continue link's strip, a scrollTop the "browser" clamps). Covers the mode
 * transitions, telling our scrolls from the user's and the browser's, the
 * spring and its retargeting, the spacer's maths, and compensation for
 * content inserted above the view.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestChatScroller.js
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

// --- the fake layout ---

let frames = [];
let clock = 0;
globalThis.requestAnimationFrame = (fn) => frames.push(fn);

/** Runs animation frames (each `ms` apart) until none is requested, or `max`. */
function runFrames (ms, max) {
    let n = 0;
    while (frames.length && n < (max || 1000)) {
        const due = frames;
        frames = [];
        clock += ms;
        due.forEach(fn => fn(clock));
        n++;
    }
    return n;
}

class FakeLayout {

    constructor (clientHeight) {
        this.client = clientHeight;
        this.top = 0;
        this.strip = 104; // the continue link's sticky strip, in flow at the end
        this.tiles = [];
        this.classes = new Set();
        this.selection = { isCollapsed: true, anchorNode: null };
        this.spacer = null;
        this.linkShown = false;
        this.followsGrowth = true;
        this.element = this.newScrollElement();
    }

    newScrollElement () {
        const layout = this;
        const doc = {
            createElement: () => ({ className: "", style: { height: "0px" } }),
            getSelection: () => layout.selection,
            addEventListener () {},
            removeEventListener () {}
        };
        return {
            ownerDocument: doc,
            children: [{}],
            firstElementChild: {},
            classList: { add: c => layout.classes.add(c), remove: c => layout.classes.delete(c), contains: c => layout.classes.has(c) },
            addEventListener () {},
            removeEventListener () {},
            insertBefore (el) {
                layout.spacer = el;
            },
            contains: (node) => node === "inside",
            getBoundingClientRect: () => ({ top: 0 }),
            get clientHeight () {
                return layout.client;
            },
            get clientWidth () {
                return 400;
            },
            get scrollHeight () {
                return layout.scrollHeight();
            },
            get scrollTop () {
                layout.top = Math.min(layout.top, Math.max(0, layout.scrollHeight() - layout.client)); // layout clamps it
                return layout.top;
            },
            set scrollTop (v) {
                layout.top = Math.max(0, Math.min(Math.round(v), layout.scrollHeight() - layout.client));
            }
        };
    }

    spacerHeight () {
        return this.spacer ? parseFloat(this.spacer.style.height) || 0 : 0;
    }

    contentHeight () {
        return this.tiles.reduce((sum, t) => sum + t.h + (t.gap || 0), 0);
    }

    scrollHeight () {
        return Math.max(this.client, this.contentHeight() + this.spacerHeight() + this.strip);
    }

    bottom () {
        return this.scrollHeight() - this.client;
    }

    tileTop (tile) {
        let y = 0;
        for (const t of this.tiles) {
            y += t.gap || 0; // a margin above the tile
            if (t === tile) {
                return y;
            }
            y += t.h;
        }
        return null;
    }

    addTile (h, index) {
        const layout = this;
        const tile = {
            h: h,
            isConnected: true,
            get offsetHeight () {
                return this.h;
            },
            getBoundingClientRect () {
                const top = layout.tileTop(this) - layout.top;
                return { top: top, bottom: top + this.h, height: this.h };
            }
        };
        if (index === undefined) {
            this.tiles.push(tile);
        } else {
            this.tiles.splice(index, 0, tile);
        }
        return tile;
    }

    host () {
        const layout = this;
        return {
            element: () => layout.element,
            tileElements: () => layout.tiles.slice(),
            followsGrowth: () => layout.followsGrowth,
            setContinueLinkShown (b) {
                const changed = layout.linkShown !== b;
                layout.linkShown = b;
                return changed;
            }
        };
    }
}

/** A chat of `n` tiles of `h` px in a `client` px viewport, landed at the bottom. */
function newChat (n, h, client) {
    const layout = new FakeLayout(client || 800);
    for (let i = 0; i < n; i++) {
        layout.addTile(h || 100);
    }
    const scroller = SvGlobals.get("SvChatScroller").clone().setHost(layout.host()).attach();
    scroller.didOpen();
    scroller.setLandingUntil(0);
    scroller.onScrollEvent(); // the landing write's own event
    return { layout, scroller };
}

function writesIn (fn) {
    const trace = SvGlobals.get("SvScrollTrace").shared();
    const before = trace.events().length;
    fn();
    return trace.events().slice(before).filter(e => e.k === "write");
}

(async () => {
    await boot();
    check(!!SvGlobals.get("SvChatScroller"), "SvChatScroller loaded");

    console.log("\nin Node, as on a table host");
    {
        const Scroller = SvGlobals.get("SvChatScroller");
        const Trace = SvGlobals.get("SvScrollTrace");
        check(!Scroller.isInRealBrowser(), "Node with strvct's shims (a document object, no window size) is not a real browser");
        Trace.shared().enable();
        Trace.shared().record("write", { from: 0, to: 1 });
        check(!Trace.shared().isEnabled() && Trace.shared().events().length === 0 && Trace.shared().viewportSize() === null, "the recorder will not turn on, records nothing, reads no window");
        const host = { element: () => { throw new Error("touched the DOM"); }, tileElements: () => [], followsGrowth: () => true, setContinueLinkShown: () => false };
        const scroller = Scroller.clone().setHost(host).attach();
        let ran = false;
        scroller.didOpen();
        scroller.didSendOwnMessage({});
        scroller.continueToLatest();
        scroller.willInsertAbove(() => { ran = true; });
        check(!scroller.isAttached() && ran, "the scroller attaches nothing and every entry point is a no-op (willInsertAbove still runs its function)");
    }
    SvGlobals.get("SvChatScroller").setAllowsHeadless(true); // the rest runs against the fake layout
    SvGlobals.get("SvScrollTrace").shared().setAllowsHeadless(true).enable();

    console.log("\nopening");
    {
        const { layout, scroller } = newChat(30, 100);
        check(layout.top === layout.bottom(), "lands at the bottom (" + layout.top + ")");
        check(scroller.mode() === "following", "and follows");
        check(layout.spacerHeight() === 0, "with no spacer");
    }

    console.log("\ntelling scrolls apart");
    {
        const { layout, scroller } = newChat(30, 100);
        scroller.write(1000, "test");
        scroller.onScrollEvent();
        check(scroller.mode() === "following", "a scroll event where our write left the view is ours: nothing changes");
        layout.top = 900; // a clamp, a focus: no input came first
        scroller.onScrollEvent();
        const last = SvGlobals.get("SvScrollTrace").shared().events().slice(-1)[0];
        check(last.k === "scroll" && last.cls === "browser" && scroller.mode() === "following", "a scroll with no input is the browser's: mode unchanged");
        scroller.onWheelEvent({ deltaY: -40 });
        check(scroller.mode() === "reading", "a wheel up is reading, in its own handler");
        layout.top = 860;
        scroller.onScrollEvent();
        const userScroll = SvGlobals.get("SvScrollTrace").shared().events().filter(e => e.k === "scroll").slice(-1)[0];
        check(userScroll.cls === "user", "the scroll it sets off is the user's");
        check(layout.classes.has("sv-user-scrolling"), "the scrollbar shows while the user scrolls");
    }

    console.log("\nmodes");
    {
        const { layout, scroller } = newChat(30, 100);
        scroller.onKeyDownEvent({ key: "PageUp" });
        check(scroller.mode() === "reading", "PageUp: reading");
        scroller.onWheelEvent({ deltaY: 40 });
        layout.top = layout.bottom() - 200;
        scroller.onScrollEvent();
        check(scroller.mode() === "reading", "a user scroll down that stops short of the bottom stays reading");
        scroller.onWheelEvent({ deltaY: 40 });
        layout.top = layout.bottom() - 3;
        scroller.onScrollEvent();
        check(scroller.mode() === "following", "a user scroll down to within 4 px of the bottom follows again");
        scroller.onTouchStartEvent({ touches: [{ clientY: 300 }] });
        scroller.onTouchMoveEvent({ touches: [{ clientY: 320 }] });
        check(scroller.mode() === "reading", "a finger moving down (content up): reading");
        scroller.continueToLatest();
        check(scroller.mode() === "following", "continue to the latest: following");
        layout.selection = { isCollapsed: false, anchorNode: "inside" };
        scroller.onSelectionChangeEvent();
        check(scroller.mode() === "reading", "a selection inside the list: reading");
        layout.selection = { isCollapsed: true, anchorNode: null };
        scroller.continueToLatest();
        runFrames(16);
        const tap = writesIn(() => {
            scroller.onPointerDownEvent({ target: {}, offsetX: 10 }); // a roll button, a choice
            scroller.onLayoutChanged("resize");
        });
        check(scroller.mode() === "following" && tap.length === 0, "a tap on content (Roll, a choice) changes nothing and writes nothing");
        scroller.onPointerDownEvent({ target: layout.element, offsetX: 405 });
        check(scroller.mode() === "reading", "a press on the scrollbar: reading");
    }

    console.log("\nfollowing (narration on)");
    {
        const { layout, scroller } = newChat(30, 100);
        const reply = layout.addTile(50);
        scroller.onLayoutChanged("resize");
        check(scroller.spring() !== null, "growth starts the spring");
        runFrames(16, 3);
        reply.h = 400; // keeps growing while the spring runs
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(scroller.spring() === null && layout.top === layout.bottom(), "the spring retargets each frame and arrives at the new bottom (" + layout.top + " / " + layout.bottom() + ")");
        const slow = newChat(30, 100);
        slow.layout.addTile(300);
        slow.scroller.onLayoutChanged("resize");
        const fastFrames = runFrames(16);
        const slowChat = newChat(30, 100);
        slowChat.layout.addTile(300);
        slowChat.scroller.onLayoutChanged("resize");
        const slowFrames = runFrames(33);
        check(Math.abs(fastFrames * 16 - slowFrames * 33) < 120, "frame-rate independent: about the same time at 60 and 30 fps (" + fastFrames * 16 + " ms, " + slowFrames * 33 + " ms)");
        const far = newChat(30, 100);
        far.scroller.onKeyDownEvent({ key: "Home" });
        far.layout.top = 0;
        far.scroller.onScrollEvent();
        far.scroller.continueToLatest();
        check(far.scroller.spring() === null && far.layout.top === far.layout.bottom(), "more than 2 screens away: a snap, not a spring");
    }

    console.log("\nreading");
    {
        const { layout, scroller } = newChat(30, 100);
        scroller.onWheelEvent({ deltaY: -40 });
        layout.top = 1500;
        scroller.onScrollEvent();
        const w = writesIn(() => {
            layout.addTile(300);
            scroller.onLayoutChanged("resize");
            layout.tiles[layout.tiles.length - 1].h = 600;
            scroller.onLayoutChanged("resize");
            runFrames(16);
        });
        check(w.length === 0 && layout.top === 1500, "growth below: 0 writes, nothing moves");
        check(layout.linkShown, "the continue link shows: reading with content below");
    }

    console.log("\ninserted above");
    {
        const { layout, scroller } = newChat(30, 100);
        scroller.onWheelEvent({ deltaY: -40 });
        layout.top = 1550;
        scroller.onScrollEvent();
        const seen = layout.tiles[15];
        const before = seen.getBoundingClientRect().top;
        layout.addTile(240, 0); // a history window, a late image above
        scroller.onLayoutChanged("resize");
        check(seen.getBoundingClientRect().top === before && layout.top === 1790, "content inserted above: one write, the tile in view stays put (" + layout.top + ")");
        scroller.willInsertAbove(() => {
            layout.tiles[2].h = 0; // compaction hides a tile above
        });
        check(seen.getBoundingClientRect().top === before, "hidden above, through willInsertAbove: the tile in view stays put");
        check(scroller.mode() === "reading", "and the mode is unchanged");
    }
    {
        const { layout, scroller } = newChat(30, 100);
        layout.tiles.forEach(t => {
            t.gap = 20; // margins between tiles
        });
        scroller.onLayoutChanged("resize");
        scroller.onWheelEvent({ deltaY: -40 });
        layout.top = layout.tileTop(layout.tiles[20]) - 10; // the viewport top in the gap above tile 20
        scroller.onScrollEvent();
        const seen = layout.tiles[20];
        const before = seen.getBoundingClientRect().top;
        layout.tiles[3].h = 1800; // a compacted reply shown again above
        scroller.onLayoutChanged("resize");
        check(seen.getBoundingClientRect().top === before, "with the viewport top in a gap between tiles, content shown again above is still compensated (0 px)");
    }
    {
        const { layout, scroller } = newChat(30, 100);
        layout.tiles.forEach(t => {
            t.gap = 20;
        });
        scroller.onLayoutChanged("resize");
        runFrames(16);
        const seen = layout.tiles[28];
        const before = seen.getBoundingClientRect().top; // following, at the bottom
        const w = writesIn(() => {
            layout.tiles[3].h = 1800; // shown again above, then hidden again
            scroller.onLayoutChanged("resize");
            layout.tiles[3].h = 100;
            scroller.onLayoutChanged("resize");
            runFrames(16);
        });
        check(w.length > 0 && w.every(x => /^compensate/.test(x.why)) && seen.getBoundingClientRect().top === before, "following: a tile above flashing in and out is compensated (0 px), never followed or snapped to (" + w.map(x => x.why).join(",") + ")");
    }

    console.log("\nsending");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        const anchorTop = layout.tileTop(mine);
        check(layout.spacerHeight() === 800 - (layout.contentHeight() + 104 - anchorTop), "the spacer is the room the message needs to sit at the top (" + layout.spacerHeight() + ")");
        runFrames(16);
        check(layout.top === anchorTop, "your message springs to the top (" + layout.top + " / " + anchorTop + ")");
        const reply = layout.addTile(100);
        scroller.onLayoutChanged("resize");
        check(layout.spacerHeight() === 800 - (80 + 100 + 104), "the spacer shrinks as the reply grows (" + layout.spacerHeight() + ")");
        runFrames(16);
        check(layout.top === anchorTop, "while the reply is shorter than the screen, your message stays at the top");
        reply.h = 1500;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(layout.spacerHeight() === 0 && layout.top === layout.bottom(), "past a screen, the spacer is 0 and the view follows the reply's bottom");
        scroller.didOpen();
        check(layout.spacerHeight() === 0, "leaving or reopening removes the spacer");
    }

    console.log("\nthe browser's clamp");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const card = layout.addTile(200); // a roll card in the reply
        scroller.onLayoutChanged("resize");
        const anchorTop = layout.tileTop(mine);
        card.h = 132; // it shrinks: layout clamps scrollTop before the pass can regrow the spacer
        const clamped = layout.element.scrollTop;
        scroller.onScrollEvent(); // the clamp's scroll event: the browser's
        const w = writesIn(() => scroller.onLayoutChanged("resize"));
        check(clamped < anchorTop && layout.top === anchorTop && w.length === 1 && w[0].why === "compensate:clamp", "a clamp is undone in the same pass, once the spacer has the room (" + clamped + " -> " + layout.top + ")");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.top -= 10; // the browser moves the view (a focus): no write of ours follows
        scroller.onScrollEvent();
        layout.addTile(300);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(layout.top === layout.bottom(), "a spring that starts after a browser scroll still runs (its baseline is where it starts, not our last write)");
    }

    console.log("\nnarration off");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        check(layout.top === layout.tileTop(mine), "the send still snaps your message to the top");
        const w = writesIn(() => {
            const reply = layout.addTile(200);
            scroller.onLayoutChanged("resize");
            reply.h = 2000;
            scroller.onLayoutChanged("resize");
            runFrames(16);
        });
        check(w.length === 0, "then the reply appears below with no movement (0 writes)");
        check(layout.linkShown, "and the continue link shows for what lands below");
        scroller.continueToLatest();
        runFrames(16);
        check(layout.top === layout.bottom() && !layout.linkShown, "continue to the latest: at the bottom, the link hides");
    }

    console.log("\nthe user wins");
    {
        const { layout, scroller } = newChat(30, 100);
        layout.addTile(600);
        scroller.onLayoutChanged("resize");
        runFrames(16, 2);
        scroller.onWheelEvent({ deltaY: -10 });
        check(scroller.spring() === null && scroller.mode() === "reading", "an upward wheel mid-spring stops it at once");
        const w = writesIn(() => runFrames(16));
        check(w.length === 0, "and no frame writes after it");
    }

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
