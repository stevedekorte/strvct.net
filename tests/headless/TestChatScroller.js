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
        this.revealing = false; // a reply being revealed (the host's isRevealing)
        this.replyMark = 0; // changes when a reply finishes or is shown whole (the host's replyMark)
        this.element = this.newScrollElement();
    }

    newScrollElement () {
        const layout = this;
        const doc = {
            createElement: () => ({ className: "", style: { height: "0px" }, remove () {
                layout.spacer = null;
            } }),
            body: { tagName: "BODY" },
            getSelection: () => layout.selection,
            addEventListener () {},
            removeEventListener () {}
        };
        return {
            ownerDocument: doc,
            children: [{}],
            firstElementChild: {},
            classList: { add: c => layout.classes.add(c), remove: (...cs) => cs.forEach(c => layout.classes.delete(c)), contains: c => layout.classes.has(c) },
            addEventListener () {},
            removeEventListener () {},
            insertBefore (el) {
                layout.spacer = el;
            },
            contains: (node) => node === "inside" || layout.tiles.includes(node) || node === layout.element,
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

    newTile (h) {
        const layout = this;
        return {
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
    }

    addTile (h, index) {
        const tile = this.newTile(h);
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
            isRevealing: () => layout.revealing,
            replyMark: () => layout.replyMark,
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

/** The trace events recorded while fn ran (counted, not sliced by index: the ring buffer drops its oldest when full). */
function eventsIn (fn) {
    const trace = SvGlobals.get("SvScrollTrace").shared();
    const before = trace.recordedCount();
    fn();
    const n = trace.recordedCount() - before;
    if (n > trace.maxEvents()) {
        throw new Error("more events than the ring buffer keeps: " + n);
    }
    return n === 0 ? [] : trace.events().slice(-n);
}

function writesIn (fn) {
    return eventsIn(fn).filter(e => e.k === "write");
}

/** Writes that only undo the browser's clamp in the same pass (the view goes back where it was: nothing painted moves). */
function onlyClampUndos (writes) {
    return writes.every(w => w.why === "compensate:clamp");
}

(async () => {
    await boot();
    check(!!SvGlobals.get("SvChatScroller"), "SvChatScroller loaded");

    console.log("\nin Node, as on a table host");
    {
        const Scroller = SvGlobals.get("SvChatScroller");
        const Trace = SvGlobals.get("SvScrollTrace");
        check(!SvGlobals.get("SvPlatform").hasBrowserWindow(), "Node with strvct's shims (a document object, no window size) is not a real browser");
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
        scroller.write(1000, "test", { height: layout.scrollHeight(), client: layout.client });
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
        scroller.onKeyDownEvent({ key: "PageUp", target: layout.tiles[0] });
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
        check(scroller.mode() === "following" && tap.length === 0, "a tap on content (a request card, a choice) changes nothing and writes nothing");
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
        far.scroller.onKeyDownEvent({ key: "Home", target: far.layout.tiles[0] });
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

    console.log("\nsending, narration off: your message is pinned to the top");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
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
        check(layout.spacerHeight() === 0 && layout.top === anchorTop, "past a screen, the spacer is 0 and nothing moves");
        scroller.didOpen();
        check(layout.spacerHeight() === 0, "leaving or reopening removes the spacer");
    }

    console.log("\nsending, narration on: no pin, the view follows to the bottom (a field report, 2026-12-18)");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        check(scroller.anchorTop() === null && scroller.anchorElement() === null && layout.spacerHeight() === 0, "no anchor and no spacer");
        check(layout.top === layout.bottom() && layout.top < layout.tileTop(mine), "the view ends at the bottom, your message just above it, not at the top (" + layout.top + ")");
        const reply = layout.addTile(60);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        reply.h = 700;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(layout.top === layout.bottom() && layout.spacerHeight() === 0, "the reply is followed as it grows, to its bottom");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onWheelEvent({ deltaY: -40 });
        layout.top -= 600;
        scroller.onScrollEvent();
        check(scroller.mode() === "reading", "(reading, 600 px up)");
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        check(scroller.mode() === "following" && layout.top === layout.bottom(), "a send while reading follows again and glides to the bottom");
    }

    console.log("\nthe browser's clamp");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false; // the pin's spacer gives the room to undo it
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const card = layout.addTile(200); // a request card in the reply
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

    console.log("\na reply longer than the screen (a field report, 2026-12-11)");
    /** A send, then a reply revealed sentence by sentence; `swapAt` replaces your message's tile mid-reply. */
    const revealLongReply = (layout, scroller, opts) => {
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const anchorTop = layout.tileTop(mine);
        const reply = layout.addTile(30);
        const seen = [];
        for (let i = 1; i <= 50; i++) {
            if (i === opts.swapAt) { // a local copy of the message replaced by the saved one: a new tile, same place
                mine.isConnected = false;
                layout.tiles.splice(layout.tiles.indexOf(mine), 1, layout.newTile(80));
            }
            reply.h = 30 + i * 26; // a line revealed
            scroller.onLayoutChanged("resize");
            runFrames(16);
            seen.push({ top: layout.top, spacer: layout.spacerHeight(), gap: layout.bottom() - layout.top });
        }
        return { anchorTop, seen, reply };
    };
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const { anchorTop, seen } = revealLongReply(layout, scroller, {});
        const filled = seen.findIndex(x => x.spacer === 0);
        check(seen.every(x => x.top === anchorTop), "narration off: while the reply fills the screen and passes it, nothing moves: your message stays at the top");
        check(filled > 0 && seen.slice(filled).every(x => x.spacer === 0), "the spacer reaches 0 once the content reaches the bottom, and stays 0");
        check(layout.spacerHeight() === 0 && layout.bottom() === layout.contentHeight() + 104 - 800, "no gap: the bottom is the real end of the content");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        revealLongReply(layout, scroller, { swapAt: 3 });
        check(layout.spacerHeight() === 0 && layout.bottom() === layout.contentHeight() + 104 - 800, "your message's tile replaced mid-reply (stand-in swapped for the saved copy): the spacer still drains to 0, no gap (spacer " + layout.spacerHeight() + ")");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const { seen } = revealLongReply(layout, scroller, {});
        check(seen.every(x => x.spacer === 0) && layout.top === layout.bottom(), "narration on: no spacer at any point, and the reply is followed to its bottom");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const reply = layout.addTile(1200);
        scroller.onLayoutChanged("resize");
        runFrames(16, 5);
        scroller.onWheelEvent({ deltaY: -60 });
        layout.top -= 400;
        scroller.onScrollEvent();
        reply.h = 1500; // still revealing while the user reads
        scroller.onLayoutChanged("resize");
        scroller.onWheelEvent({ deltaY: 60 });
        layout.element.scrollTop = 1e9; // the user scrolls all the way down
        scroller.onScrollEvent();
        check(scroller.mode() === "following" && layout.bottom() - layout.top === 0 && layout.spacerHeight() === 0, "a user scroll to the bottom during a reply lands at the real end (gap 0) and Following re-engages");
        reply.h = 1800;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(layout.top === layout.bottom(), "and Following then keeps the bottom in view");
        scroller.onWheelEvent({ deltaY: -60 });
        layout.top -= 300;
        scroller.onScrollEvent();
        scroller.onWheelEvent({ deltaY: 60 });
        layout.element.scrollTop = 1e9;
        scroller.onScrollEvent();
        check(scroller.mode() === "following" && layout.bottom() - layout.top === 0 && layout.bottom() === layout.contentHeight() + 104 - 800, "after the reply, a scroll to the bottom lands at the real end too (gap 0), following again");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const anchorTop = layout.tileTop(mine);
        const reply = layout.addTile(30);
        const w = writesIn(() => {
            for (let i = 1; i <= 50; i++) {
                reply.h = 30 + i * 26;
                scroller.onLayoutChanged("resize");
                runFrames(16);
            }
        });
        check(layout.top === anchorTop && w.length === 0, "narration off: the snap to the top, then no movement as the reply fills and passes the screen");
        check(layout.spacerHeight() === 0 && layout.bottom() === layout.contentHeight() + 104 - 800, "and the spacer is gone once the content fills the screen (no gap below the reply)");
    }

    console.log("\na hidden list (a field report, 2026-12-17)");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const before = { top: layout.top, spacer: layout.spacerHeight() };
        const shown = layout.tiles.slice();
        layout.client = 0; // the pane is hidden: everything measures 0
        layout.tiles = [];
        layout.top = 0;
        const w = writesIn(() => scroller.onLayoutChanged("resize"));
        check(w.length === 0 && layout.spacerHeight() === before.spacer, "a hidden list is left alone: no write, the spacer unchanged (" + layout.spacerHeight() + ")");
        layout.client = 800;
        layout.tiles = shown;
        layout.top = before.top;
        scroller.onLayoutChanged("resize");
        check(layout.top === before.top && layout.spacerHeight() === before.spacer, "shown again, it is where it was");
    }

    console.log("\nnarration off: the send snap survives layout (a field report, 2026-12-17)");
    const traceKinds = eventsIn;
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        const placeholder = layout.addTile(300); // the reply's working line under your message
        scroller.didSendOwnMessage(mine);
        runFrames(16, 12); // mid-spring
        const anchorTop = layout.tileTop(mine);
        const ev = traceKinds(() => {
            mine.isConnected = false; // a local copy of the message replaced by the saved one...
            layout.tiles.splice(layout.tiles.indexOf(mine), 1, layout.newTile(80));
            placeholder.h = 0; // ...as content below shrinks: layout clamps the view under the spring
            const before = scroller.lastWritten();
            const clampedTo = layout.element.scrollTop;
            check(clampedTo < before, "(the clamp moved the view under the spring: " + Math.round(before) + " -> " + clampedTo + ")");
            runFrames(16, 1); // the next frame sees the view where it did not leave it
            scroller.onLayoutChanged("resize");
            runFrames(16);
        });
        check(!ev.some(e => e.k === "spring" && e.why === "moved"), "the send's spring is not stopped by the move (it was: 'moved', and the message stopped short)");
        check(layout.top === anchorTop, "your message still reaches the top (" + layout.top + " / " + anchorTop + ")");
        const w = writesIn(() => {
            const reply = layout.addTile(200);
            scroller.onLayoutChanged("resize");
            reply.h = 1400;
            scroller.onLayoutChanged("resize");
            runFrames(16);
        });
        check(w.length === 0 && layout.top === anchorTop && layout.spacerHeight() === 0, "then nothing moves as the reply arrives, and the spacer is gone once it fills the screen");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16, 4);
        layout.top -= 40; // layout (not the user) moved the view mid-spring
        runFrames(16);
        check(layout.top === layout.tileTop(mine), "a layout move mid-spring: the send carries on to the top");
        scroller.didSendOwnMessage(mine);
        runFrames(16, 3);
        scroller.onWheelEvent({ deltaY: -30 });
        const w = writesIn(() => runFrames(16));
        check(w.length === 0 && scroller.mode() === "reading", "the user's scroll still stops it at once");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16, 4);
        layout.top -= 40;
        const ev = traceKinds(() => {
            runFrames(16, 1);
            scroller.onLayoutChanged("resize");
            runFrames(16);
        });
        check(ev.some(e => e.k === "spring" && e.phase === "stop" && e.why === "moved") && ev.some(e => e.k === "spring" && e.phase === "start" && e.why === "follow"),
            "narration on: a spring moved by layout stops, and the follow spring takes over");
        check(layout.top === layout.bottom(), "(to the bottom: with narration on a send is not pinned)");
    }

    console.log("\na tap holds the view: request cards and choices never move it (review round 1)");
    /** A chat whose last reply filled the screen (spacer used up), or did not (spacer room left), then a request card tapped. */
    const tapCase = (roomLeft) => {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const reply = layout.addTile(roomLeft ? 120 : 1500);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        const card = layout.addTile(90); // the roll request, shown when the reveal ended
        scroller.onLayoutChanged("resize");
        runFrames(16);
        return { layout, scroller, reply, card };
    };
    for (const roomLeft of [false, true]) {
        const { layout, scroller, card } = tapCase(roomLeft);
        const label = roomLeft ? "spacer room left (" + layout.spacerHeight() + " px)" : "spacer used up";
        const top = layout.top;
        const w = writesIn(() => {
            scroller.onPointerDownEvent({ target: card, offsetX: 10 }); // tap the card
            card.h += 63; scroller.onLayoutChanged("resize"); runFrames(16); // its result and what comes with it: what grew at 390 px in a field report
            card.h -= 57; scroller.onLayoutChanged("resize"); runFrames(16);
            layout.addTile(104); scroller.onLayoutChanged("resize"); runFrames(16); // the next reply's working line
        });
        check(onlyClampUndos(w) && layout.top === top, "a card tapped, to its result, " + label + ": 0 px; no write but a clamp undone in the same pass (" + (layout.top - top) + " px, " + w.length + " undo)");
        layout.revealing = true; // the next reply starts being revealed
        const reply2 = layout.addTile(60);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        reply2.h = 900;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(!scroller.isHeldByTap() && layout.top === layout.bottom(), "then the reply's reveal releases the hold and is followed, " + label);
    }
    {
        const { layout, scroller } = tapCase(false);
        const choice = layout.addTile(160);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        const top = layout.top;
        const w = writesIn(() => {
            scroller.onKeyDownEvent({ key: "Enter", target: choice }); // a choice answered from the keyboard
            choice.h = 60; scroller.onLayoutChanged("resize"); runFrames(16); // it collapses to the answer
            layout.addTile(140); scroller.onLayoutChanged("resize"); runFrames(16);
        });
        check(onlyClampUndos(w) && layout.top === top, "a choice answered (Enter on it): 0 px; no write but a clamp undone in the same pass (" + w.length + " undo)");
    }
    {
        const { layout, scroller, reply } = tapCase(false);
        layout.revealing = true;
        scroller.onPointerDownEvent({ target: reply, offsetX: 10 }); // a tap on the text while it is being revealed
        reply.h += 300;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(!scroller.isHeldByTap() && layout.top === layout.bottom(), "a tap while a reply is being revealed holds nothing: the reveal is still followed");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false; // the snap is narration off's
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16, 3);
        scroller.onPointerDownEvent({ target: mine, offsetX: 10 });
        runFrames(16);
        check(layout.top === layout.tileTop(mine), "a tap during your send's snap does not stop the snap");
        const tapped = layout.addTile(50);
        scroller.onLayoutChanged("resize");
        scroller.continueToLatest();
        check(!scroller.isHeldByTap(), "a send, Continue to the latest, or a scroll back to the bottom releases the hold");
        layout.tiles.splice(layout.tiles.indexOf(tapped), 1);
    }

    console.log("\nkeys from anywhere on the page (review round 1)");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const doc = layout.element.ownerDocument;
        scroller.onPointerDownEvent({ target: layout.tiles[3], offsetX: 10 }); // a click on chat text: focus stays on the page
        scroller.onKeyDownEvent({ key: "PageUp", target: doc.body, shiftKey: false });
        check(scroller.mode() === "reading", "PageUp with focus on the page, after a click in the list: reading");
        scroller.continueToLatest();
        runFrames(16);
        scroller.onKeyDownEvent({ key: "ArrowUp", target: { tagName: "DIV", isContentEditable: true } });
        scroller.onKeyDownEvent({ key: " ", target: { tagName: "TEXTAREA" }, shiftKey: true });
        check(scroller.mode() === "following", "ArrowUp or Shift+Space typed in an editable field counts for nothing");
        scroller.onPointerDownEvent({ target: { tagName: "BUTTON" }, offsetX: 10 }); // a press somewhere else on the page
        scroller.onKeyDownEvent({ key: "PageUp", target: doc.body, shiftKey: false });
        check(scroller.mode() === "following", "a page key after a press outside the list is not this list's");
        scroller.onKeyDownEvent({ key: " ", target: layout.tiles[2], shiftKey: true });
        check(scroller.mode() === "reading", "Shift+Space with focus in the list: reading");
    }

    console.log("\ndetaching, hidden mid-spring, retired tiles (review round 1)");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onWheelEvent({ deltaY: -10 }); // the scrollbar shows, its linger timer runs
        scroller.detach();
        check(!scroller.isAttached() && layout.spacer === null && !layout.classes.has("SvChatScroll") && !layout.classes.has("sv-user-scrolling") && !scroller.hasTimeoutNamed("scrollbarLinger"),
            "detach removes the spacer, the class and the scrollbar rule, and cancels the linger timer");
        scroller.didSendOwnMessage(layout.tiles[0]);
        check(layout.top === layout.top && scroller.spring() === null, "and a detached scroller does nothing");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16, 3);
        layout.client = 0;
        const w = writesIn(() => runFrames(16, 1));
        check(w.length === 0 && scroller.spring() === null, "hidden mid-spring: the spring stops, nothing is written");
    }
    {
        const { layout, scroller } = newChat(5, 100, 800);
        const seen = { observed: [], unobserved: [] };
        scroller.setObservers([{ observe: (el) => seen.observed.push(el), unobserve: (el) => seen.unobserved.push(el) }, {}]);
        const gone = layout.tiles.pop();
        gone.isConnected = false;
        scroller.onTilesChanged([{ removedNodes: [Object.assign(gone, { nodeType: 1 })] }]);
        check(seen.unobserved.length === 1 && seen.unobserved[0] === gone, "a tile that leaves the list is unobserved (not kept alive)");
    }

    console.log("\nsecond review (G5-G9, G2)");
    {
        // G5a: your message's tile is gone and content above shifts in the same pass
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        layout.addTile(100);
        scroller.onLayoutChanged("resize");
        const replacement = layout.newTile(80);
        mine.isConnected = false;
        layout.tiles.splice(layout.tiles.indexOf(mine), 1, replacement);
        scroller.onLayoutChanged("resize"); // the anchor is lost: its last top stands in
        const before = layout.top;
        layout.addTile(60, 0); // and content above grows in the same pass as a further change
        const w = writesIn(() => scroller.onLayoutChanged("resize"));
        const expectedSpacer = 800 - (layout.contentHeight() + 104 - layout.tileTop(replacement));
        check(layout.top === before + 60 && layout.top === layout.tileTop(replacement) && layout.spacerHeight() === expectedSpacer && w.length === 1,
            "a lost anchor shifted in the same pass: the spacer is sized from the shifted top (" + layout.spacerHeight() + " / " + expectedSpacer + "), the message stays at the top");
    }
    {
        // G5b: a clamp undone mid-spring does not jump the spring by the clamp
        const { layout, scroller } = newChat(30, 100, 800);
        layout.addTile(600);
        scroller.onLayoutChanged("resize");
        runFrames(16, 5);
        const shownBefore = scroller.spring().shown;
        const tail = layout.addTile(0);
        layout.top = Math.round(shownBefore) - 30; // the browser clamped 30 px under the spring...
        layout.element.scrollTop; // (as layout does)
        scroller.setRest({ top: Math.round(shownBefore), height: layout.scrollHeight() + 30 });
        scroller.onLayoutChanged("resize"); // ...and the pass undoes it
        check(Math.abs(scroller.spring().shown - shownBefore) < 1, "a clamp undone mid-spring leaves the spring where it was (" + Math.round(scroller.spring().shown) + " / " + Math.round(shownBefore) + "), not " + "a clamp further");
        layout.tiles.splice(layout.tiles.indexOf(tail), 1);
    }
    {
        // G7: an overlay scrollbar's thumb has no width to hit-test; the drag is the pointer down on the list
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onPointerDownEvent({ target: layout.element, offsetX: 200 }); // not past clientWidth
        layout.top -= 200;
        scroller.onScrollEvent();
        const last = SvGlobals.get("SvScrollTrace").shared().events().filter(e => e.k === "scroll").slice(-1)[0];
        check(last.cls === "user" && scroller.mode() === "reading", "a scroll with the pointer down on the list (an overlay scrollbar drag) is the user's: reading");
        scroller.onPointerUpEvent();
        scroller.setUserScrollUntil(0); // past the gesture's own window
        scroller.continueToLatest();
        runFrames(16);
        layout.top -= 50;
        scroller.onScrollEvent();
        check(scroller.mode() === "following", "after the pointer is up, a scroll with no input is the browser's again");
    }
    {
        // G8: the same curve at 30, 60, 120 and 144 Hz
        const curve = (ms) => {
            const { layout, scroller } = newChat(30, 100, 800);
            layout.addTile(700);
            scroller.onLayoutChanged("resize");
            clock = scroller.spring().time; // a frame's timestamp shares performance.now()'s timebase
            const start = clock;
            const points = [];
            let n = 0;
            while (frames.length && n++ < 400) {
                const due = frames;
                frames = [];
                clock += ms;
                due.forEach(fn => fn(clock));
                points.push([clock - start, layout.top]);
            }
            return points;
        };
        const at = (points, t) => {
            const i = points.findIndex(p => p[0] >= t);
            if (i <= 0) {
                return i === 0 ? points[0][1] : points[points.length - 1][1];
            }
            const [t0, y0] = points[i - 1], [t1, y1] = points[i];
            return y0 + (y1 - y0) * (t - t0) / (t1 - t0);
        };
        const rates = { 30: 1000 / 30, 60: 1000 / 60, 120: 1000 / 120, 144: 1000 / 144 };
        const curves = Object.fromEntries(Object.entries(rates).map(([hz, ms]) => [hz, curve(ms)]));
        const worst = (hz) => Math.max(...[100, 200, 300, 400, 600, 800].map(t => Math.abs(at(curves[hz], t) - at(curves[60], t))));
        check(worst(120) <= 1 && worst(144) <= 1, "120 Hz and 144 Hz draw the 60 Hz curve within a pixel (" + worst(120).toFixed(2) + ", " + worst(144).toFixed(2) + " px)");
        check(worst(30) <= 2, "and 30 fps within its frame's rounding (" + worst(30).toFixed(2) + " px)");
    }
    {
        // G9: input that is not a vertical scroll
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onWheelEvent({ deltaY: 0, deltaX: 40 });
        check(scroller.mode() === "following" && !layout.classes.has("sv-user-scrolling"), "a sideways swipe or a pinch (deltaY 0) is not a scroll");
        const button = { tagName: "BUTTON", getAttribute: () => null };
        layout.tiles[5].button = button;
        const inList = layout.element.contains;
        layout.element.contains = (node) => node === button || inList(node);
        scroller.onKeyDownEvent({ key: "ArrowUp", target: button });
        check(scroller.mode() === "following", "an arrow on a focused button in the list moves within it, not the list");
        scroller.onKeyDownEvent({ key: " ", target: button });
        check(scroller.mode() === "following" && scroller.isHeldByTap(), "Space on a focused button activates it: a tap (held), not a scroll");
        scroller.continueToLatest();
        scroller.onKeyDownEvent({ key: "PageUp", target: layout.tiles[3], defaultPrevented: true });
        check(scroller.mode() === "following", "a key the page already handled (defaultPrevented) counts for nothing");
    }
    {
        // G2: the view retires within the scrollbar's linger
        const host = { el: null };
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onWheelEvent({ deltaY: -20 });
        scroller.detach();
        let threw = null;
        try {
            scroller.host().element = () => host.el; // retired: no element any more
            scroller.hideScrollbar();
        } catch (e) {
            threw = e;
        }
        check(threw === null && !scroller.hasTimeoutNamed("scrollbarLinger"), "retired within the scrollbar's 800 ms: no timer left, and hiding it is a no-op");
        check(layout.classes.size === 0, "(its classes were removed at detach)");
    }
    {
        // willInsertAbove with no remembered tile: it measures first
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onWheelEvent({ deltaY: -40 });
        layout.top = 1500;
        scroller.setHold(null);
        const seen = layout.tiles[15];
        const before = seen.getBoundingClientRect().top;
        scroller.willInsertAbove(() => layout.addTile(120, 0));
        check(seen.getBoundingClientRect().top === before, "willInsertAbove with no tile remembered: it finds one first, and nothing seen moves");
    }

    console.log("\nyour message shown when the send is asked, or later (a field report, 2026-12-18)");
    for (const narrationOn of [false, true]) {
        const label = narrationOn ? "narration on" : "narration off";
        {
            const { layout, scroller } = newChat(30, 100, 800);
            layout.followsGrowth = narrationOn;
            const mine = layout.addTile(80);
            scroller.expectOwnMessage(() => mine);
            runFrames(16);
            check(narrationOn ? (layout.top === layout.bottom() && scroller.anchorTop() === null && layout.spacerHeight() === 0) : layout.top === layout.tileTop(mine),
                label + ", shown when asked: " + (narrationOn ? "no pin, no spacer, the view at the bottom" : "your message goes to the top"));
        }
        {
            const { layout, scroller } = newChat(30, 100, 800);
            layout.followsGrowth = narrationOn;
            let shown = null; // the send is asked before the message shows: only the host's copy will show it
            scroller.expectOwnMessage(() => shown);
            runFrames(16);
            const before = layout.top;
            const copy = layout.addTile(80); // ~170 ms later the copy appears...
            shown = copy;
            scroller.onLayoutChanged("resize"); // ...and its tile resizes the list
            runFrames(16);
            check(narrationOn ? (layout.top === layout.bottom() && scroller.anchorTop() === null && layout.spacerHeight() === 0) : (before !== layout.top && layout.top === layout.tileTop(copy)),
                label + ", shown later (a different tile): " + (narrationOn ? "no pin, no spacer, the view at the bottom" : "it still goes to the top (" + layout.top + " / " + layout.tileTop(copy) + ")"));
            const w = writesIn(() => {
                const reply = layout.addTile(200);
                scroller.onLayoutChanged("resize");
                reply.h = narrationOn ? 300 : 1500;
                scroller.onLayoutChanged("resize");
                runFrames(16);
            });
            if (!narrationOn) {
                check(w.length === 0 && layout.top === layout.tileTop(copy), "and then, narration off, nothing moves");
            }
        }
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false; // only a pin waits for its message
        scroller.expectOwnMessage(() => null);
        scroller.setExpectedSend(Object.assign(scroller.expectedSend(), { until: performance.now() - 1 }));
        layout.addTile(50);
        scroller.onLayoutChanged("resize");
        check(scroller.expectedSend() === null && layout.top !== null, "a message that never shows is given up");
        runFrames(16); // (the follow it started finishes here, not in the next check)
    }

    console.log("\nnarration toggled mid-reply (a field report, 2026-12-18)");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const reply = layout.addTile(120);
        scroller.onLayoutChanged("resize");
        const top = layout.top;
        const spacerBefore = layout.spacerHeight();
        layout.followsGrowth = true; // narration turned on, mid-reply
        const w = writesIn(() => { scroller.onLayoutChanged("resize"); runFrames(16); });
        check(w.length === 0 && layout.top === top && scroller.anchorTop() === null, "off -> on: the pin is let go, nothing jumps (0 writes)");
        reply.h = 120 + spacerBefore + 400;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(layout.spacerHeight() === 0 && layout.top === layout.bottom(), "the spacer drains as the reply grows (no leftover), then the reply is followed");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const reply = layout.addTile(120);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        layout.followsGrowth = false; // narration turned off, mid-reply
        const top = layout.top;
        const w = writesIn(() => { reply.h = 900; scroller.onLayoutChanged("resize"); runFrames(16); });
        check(w.length === 0 && layout.top === top && layout.spacerHeight() === 0, "on -> off: no snap after the fact, no spacer; nothing moves");
    }

    console.log("\nsecond review (round 2)");
    for (const how of ["a scroll up", "Continue to the latest"]) {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        let shown = null;
        scroller.expectOwnMessage(() => shown); // your message is not shown yet (the host's copy is slow)
        if (how === "a scroll up") {
            scroller.onWheelEvent({ deltaY: -40 });
            layout.top -= 700;
            scroller.onScrollEvent();
        } else {
            scroller.continueToLatest();
            runFrames(16);
        }
        const top = layout.top;
        const mode = scroller.mode();
        const copy = layout.addTile(80);
        shown = copy; // 2-3 s later the copy shows
        const w = writesIn(() => { scroller.onLayoutChanged("resize"); runFrames(16); });
        check(scroller.expectedSend() === null && layout.top === top && scroller.mode() === mode && !w.some(x => /send/.test(x.why)),
            how + " while your message is not shown yet cancels the wait: when it shows, nothing pulls you back (" + (layout.top - top) + " px)");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        const card = layout.addTile(90);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        scroller.onPointerDownEvent({ target: card, offsetX: 10 }); // a roll tapped: held
        const reply = layout.addTile(400); // the next reply arrives shown whole (the voice failed: nothing was revealed)
        layout.replyMark += 1;
        scroller.onLayoutChanged("resize");
        runFrames(16);
        check(!scroller.isHeldByTap() && layout.top === layout.bottom(), "a reply shown whole (no reveal) ends a tap's hold, and it is followed");
        reply.h += 0;
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const card = layout.addTile(90);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        scroller.onPointerDownEvent({ target: card, offsetX: 10 });
        const top = layout.top;
        const w = writesIn(() => { card.h += 60; scroller.onLayoutChanged("resize"); runFrames(16); });
        check(scroller.isHeldByTap() && w.length === 0 && layout.top === top, "(while no reply has finished, the hold still holds: 0 writes)");
    }

    console.log("\nthe continue link: whenever content is below the view, in any mode (a field report, 2026-12-18)");
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const card = layout.addTile(90);
        scroller.onLayoutChanged("resize");
        runFrames(16);
        scroller.onPointerDownEvent({ target: card, offsetX: 10 }); // narration on, a roll tapped: held
        layout.addTile(300); // what comes below it is not followed
        scroller.onLayoutChanged("resize");
        check(scroller.isHeldByTap() && layout.linkShown, "a tap's hold with text below the fold: the link shows");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        scroller.onWheelEvent({ deltaY: -40 });
        layout.top -= 300;
        scroller.onScrollEvent();
        check(scroller.mode() === "reading" && layout.linkShown, "narration on, reading with text below: the link shows");
        scroller.onWheelEvent({ deltaY: 40 });
        layout.top = layout.bottom();
        scroller.onScrollEvent();
        check(!layout.linkShown, "back at the bottom: it hides");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        const seen = [];
        layout.addTile(500); // narration on, following: a reply grows and the view glides
        scroller.onLayoutChanged("resize");
        while (frames.length) {
            runFrames(16, 1);
            seen.push(layout.linkShown);
        }
        check(seen.length > 5 && seen.every(x => !x), "an ordinary following glide never flashes it (" + seen.length + " frames)");
    }
    {
        const { layout, scroller } = newChat(30, 100, 800);
        layout.followsGrowth = false;
        const mine = layout.addTile(80);
        scroller.didSendOwnMessage(mine);
        runFrames(16);
        layout.addTile(1200);
        scroller.onLayoutChanged("resize");
        check(layout.linkShown && layout.top === layout.tileTop(mine), "narration off, your message pinned, the reply past the fold: the link shows");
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
