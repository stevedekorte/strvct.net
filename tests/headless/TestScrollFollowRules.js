#!/usr/bin/env node

"use strict";

/**
 * Headless test: the chat scroll rules (SvScrollView, _follow, _attention;
 * proposal G, docs/proposals/chat-scroll.md in the app repo). The rules are
 * pure functions of a geometry snapshot, so they run here against stubs:
 *
 * - the runway: only as much bottom padding as holding the sent message at
 *   the top needs; after that only blank still on screen; never less than the
 *   reading position needs (no scrollTop clamp when content shrinks);
 * - "at the bottom" is within 2px of the natural end (padding not counted);
 * - a follow step clears the continue strip, keeps the piece's top in view,
 *   and never goes past the natural end; it only ever moves down;
 * - "Continue to the latest" shows only after an upward user scroll since the
 *   reader was last following, never at the bottom;
 * - any user scroll makes the reader a reader; reaching the end makes them a
 *   follower again;
 * - unseen lines: each label once, in order; a node with no label is not one.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestScrollFollowRules.js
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

/** A stand-in scroll view: the real prototype, with only the state the rules read. */
function view (state = {}) {
    const proto = SvGlobals.get("SvScrollView").prototype;
    const v = Object.create(proto);
    const s = Object.assign({ isFollowing: true, hasScrolledUpSinceFollowing: false, lastKnownScrollTop: 0, unseenNodes: [] }, state);
    v.isFollowing = () => s.isFollowing;
    v.setIsFollowing = (b) => { s.isFollowing = b; return v; };
    v.hasScrolledUpSinceFollowing = () => s.hasScrolledUpSinceFollowing;
    v.setHasScrolledUpSinceFollowing = (b) => { s.hasScrolledUpSinceFollowing = b; return v; };
    v.lastKnownScrollTop = () => s.lastKnownScrollTop;
    v.unseenNodes = () => s.unseenNodes;
    v.scrollToBottomButton = () => ({ stripHeightPx: () => 104, isButtonVisible: () => !!s.stripShown });
    v.state = s;
    return v;
}

/** A geometry snapshot (content 3000px tall, a 607px viewport, as the desktop narration view). */
function geo (scrollTop, extra = {}) {
    return Object.assign({ scrollTop, clientHeight: 607, scrollHeight: 3000, naturalHeight: 3000 }, extra);
}

(async () => {
    await boot();
    check(typeof SvGlobals.get("SvScrollView").prototype.noticeArrivals === "function", "SvScrollView_attention loaded (its methods are on the prototype)");

    console.log("\nthe runway");
    {
        const v = view();
        // sent message at 2700: holding it at the top needs 2700 + 607 - 3000 = 307px
        check(v.runwayPaddingFor(geo(2393), 2700, null, 607) === 307, "while anchored: exactly the room to hold the sent message at the top (not a whole screen)");
        check(v.runwayPaddingFor(geo(2393, { naturalHeight: 3200 }), 2700, null, 307) === 107, "the reply filling the screen shrinks it");
        check(v.runwayPaddingFor(geo(2393, { naturalHeight: 3400 }), 2700, null, 107) === 0, "and once the reply passes the bottom, there is none");
        check(v.runwayPaddingFor(geo(2700), null, null, 307) === 307, "released, with that blank still on screen: kept (nothing visible moves)");
        check(v.runwayPaddingFor(geo(2000), null, null, 307) === 0, "released, scrolled away from it: gone");
        check(v.runwayPaddingFor(geo(2393), null, 2422, 0) === 29, "content shrank 29px under a view at the end: the padding takes it (no clamp)");
        check(v.runwayPaddingFor(geo(1000), null, 1000, 0) === 0, "a reading position inside the content needs none");
    }

    console.log("\nat the bottom");
    {
        const v = view();
        check(v.computeScrollTolerance() === 2, "tolerance is 2px");
        check(v.isAtBottomForGeometry(geo(2393)) === true, "exactly at the natural end");
        check(v.isAtBottomForGeometry(geo(2391)) === true, "2px above it");
        check(v.isAtBottomForGeometry(geo(2390)) === false, "3px above it is not");
        check(v.isAtBottomForGeometry(geo(2600, { scrollHeight: 3300 })) === true, "inside the runway counts as the bottom");
    }

    console.log("\na follow step");
    {
        const v = view();
        v.followMarginPx = () => 24;
        const f = (top, bottom, scrollTop, natural) => Object.assign(geo(scrollTop, { naturalHeight: natural || 3000 }), { top, bottom, height: bottom - top });
        check(v.followTargetFor(f(1500, 1550, 1200)) === null, "a piece well above the strip: no move");
        const t = v.followTargetFor(f(1700, 1760, 1200));
        check(t === 1760 + 104 + 24 - 607, "a piece under the strip: just enough to clear it (" + t + ")");
        check(v.followTargetFor(f(2880, 2896, 2300)) === 3000 - 607, "near the end: clamped at the natural end, never past it (the old 20-24px drift)");
        check(v.followTargetFor(f(1400, 2400, 1200)) === 1400 - 24, "a piece taller than the screen: its top stays in view");
        check(v.followTargetFor(f(1700, 1760, 2000)) === null, "following never moves up");
    }

    console.log("\nthe continue link");
    {
        const v = view();
        check(v.linkShowsForGeometry(geo(1000)) === false, "not shown just because the view is above the end (content arrived below)");
        v.setHasScrolledUpSinceFollowing(true);
        check(v.linkShowsForGeometry(geo(1000)) === true, "shown after the reader scrolled up");
        check(v.linkShowsForGeometry(geo(2392)) === false, "never at the bottom");
        check(v.linkShowsForGeometry(geo(0, { naturalHeight: 500, scrollHeight: 500 })) === false, "not when everything fits on one screen");
    }

    console.log("\nfollowing and reading");
    {
        const v = view({ lastKnownScrollTop: 2000 });
        v.updateFollowingFromUserScroll(geo(1600));
        check(v.isFollowing() === false && v.hasScrolledUpSinceFollowing() === true, "a scroll up: a reader, and the link may show");
        v.state.lastKnownScrollTop = 1600;
        v.updateFollowingFromUserScroll(geo(1800));
        check(v.isFollowing() === false && v.hasScrolledUpSinceFollowing() === true, "a scroll down short of the end: still a reader");
        v.state.lastKnownScrollTop = 1800;
        v.updateFollowingFromUserScroll(geo(2393));
        check(v.isFollowing() === true && v.hasScrolledUpSinceFollowing() === false, "reaching the end: following again, link gone");
        const w = view({ lastKnownScrollTop: 1000 });
        w.updateFollowingFromUserScroll(geo(1200));
        check(w.isFollowing() === false && w.hasScrolledUpSinceFollowing() === false, "a scroll down from mid-content: a reader, but no link (it was not a scroll up)");
    }

    console.log("\nunseen lines");
    {
        const roll = { nodeUnseenLabel: () => "Roll requested" };
        const ana = { nodeUnseenLabel: () => "New message from Ana" };
        const quiet = {};
        const v = view({ unseenNodes: [roll, ana, roll, quiet] });
        check(v.unseenLabel() === "Roll requested · New message from Ana", "each label once, in order of appearance");
        check(view().unseenLabel() === null, "nothing unseen: no line");
        check(v.labelForNode(quiet) === null, "a node without a label is never a line");
        const c = view();
        check(c.clearFractionFor(2007, 200, geo(1500)) === 0.5, "half of a tile on screen counts as half (it clears at 60%)");
        c.state.stripShown = true;
        check(c.clearFractionFor(1900, 200, geo(1500)) < 1, "the strip, when shown, covers the bottom of the screen");
    }

    console.log("\na roll card appearing");
    {
        const v = view();
        v.followMarginPx = () => 24;
        let glide = null;
        v.glideTo = (to, ms, from) => { glide = { to, ms, from }; return v; };
        v.bringIntoView({ top: 2300, height: 180 }, geo(1900, { naturalHeight: 2588 }));
        check(glide && glide.to === Math.min(2300 + 180 + 104 - 607, 2300 - 24, 2588 - 607), "one glide shows it whole above the strip, never past the end (" + (glide && glide.to) + ")");
        glide = null;
        v.bringIntoView({ top: 1900, height: 180 }, geo(1800));
        check(glide === null, "already on screen and clear: no move");
    }

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
