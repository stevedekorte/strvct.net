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
 * - unseen lines: each label once, in order; a node with no label is not one;
 *   only nodes conforming to SvReaderAttentionProtocol are asked;
 * - landing lasts until tiles stop appearing, so a slow load is not news;
 * - an arrival never glides during a user scroll (an iOS momentum flick).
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

/** A node that conforms to SvReaderAttentionProtocol, with the given answers. */
function attentive (answers = {}) {
    const P = SvGlobals.get("SvReaderAttentionProtocol");
    const node = Object.assign({ conformsToProtocol: (p) => p === P, nodeAsksForReaderAction: () => false, nodeIsFollowedWhenShown: () => false, nodeUnseenLabel: () => null, itemId: null }, answers);
    node.nodeIsSameItemAs = (other) => other === node || (!!other && node.itemId !== null && other.itemId === node.itemId);
    return node;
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
        const roll = attentive({ nodeUnseenLabel: () => "Roll requested" });
        const ana = attentive({ nodeUnseenLabel: () => "New message from Ana" });
        const quiet = attentive();
        const v = view({ unseenNodes: [roll, ana, roll, quiet] });
        check(v.unseenLabel() === "Roll requested · New message from Ana", "each label once, in order of appearance");
        check(view().unseenLabel() === null, "nothing unseen: no line");
        check(v.labelForNode(quiet) === null, "a node without a label is never a line");
        const duck = SvGlobals.get("SvNode").clone();
        duck.nodeUnseenLabel = () => "Duck";
        check(v.labelForNode(duck) === null, "a node that does not conform to the protocol is not asked");
        const msg = SvGlobals.get("SvConversationMessage");
        check(msg && msg.prototype.conformsToProtocol(SvGlobals.get("SvReaderAttentionProtocol")), "a conversation message conforms (asks nothing, no line, by default)");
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

    console.log("\nlanding");
    {
        const v = view();
        let landedAt = null;
        v.landedAt = () => landedAt;
        v.setLandedAt = (t) => { landedAt = t; return v; };
        v.noticedNodes = () => v.state.noticed || (v.state.noticed = new Set());
        v.scrollIntent = () => "preserve";
        v.pendingAnchorNode = () => null;
        const tiles = [];
        v.contentView = () => ({ subviews: () => tiles });
        const tile = (node) => ({ node: () => node, element: () => ({ isConnected: true, offsetTop: 0, offsetHeight: 100 }) });
        const realNow = performance.now.bind(performance);
        let now = 100000;
        performance.now = () => now;
        try {
            check(v.isLanding() === true, "nothing has appeared yet: still landing, however long the load takes");
            now += 5000;
            tiles.push(tile(attentive()));
            check(v.noticeArrivals(geo(0)).length === 0, "the history, appearing 5s after the view opened: loading, not news");
            now += 1000;
            tiles.push(tile(attentive()));
            check(v.noticeArrivals(geo(0)).length === 0, "more of it, 1s later: still loading");
            now += 1400;
            check(v.isLanding() === true, "1.4s after the last tile: still landing");
            now += 200;
            tiles.push(tile(attentive()));
            check(v.noticeArrivals(geo(0)).length === 1, "a tile after 1.5s with none: an arrival");
        } finally {
            performance.now = realNow;
        }
    }

    console.log("\nan arrival during a user scroll");
    {
        const v = view();
        let glided = false;
        let unseen = null;
        v.bringsArrivalsIntoView = () => true;
        v.bringIntoView = () => { glided = true; return v; };
        v.addUnseenNode = (n) => { unseen = n; return v; };
        const roll = attentive({ nodeAsksForReaderAction: () => true, nodeUnseenLabel: () => "Roll requested" });
        v.isInUserScrollSession = () => true;
        v.actOnArrival({ node: roll, top: 2800, height: 180 }, geo(2000));
        check(!glided && unseen === roll, "a momentum flick in progress: no glide, the line shows instead");
        v.isInUserScrollSession = () => false;
        v.actOnArrival({ node: roll, top: 2800, height: 180 }, geo(2000));
        check(glided, "no user scroll: the card is glided on screen");
    }

    console.log("\na tap or a scroll during a glide");
    {
        const v = view();
        let glide = { from: 900, to: 1100, start: 0, duration: 600 };
        let derived = 0;
        let until = 0;
        v.glide = () => glide;
        v.setGlide = (g) => { glide = g; return v; };
        v.deriveViewportRef = () => { derived++; return v; };
        v.userScrollSessionUntil = () => until;
        v.setUserScrollSessionUntil = (t) => { until = t; return v; };
        v.recordUserInput();
        check(glide === null && derived === 1, "the glide ends where it is, and that is the reading position now (nothing snaps back to where it began)");
        v.recordUserInput();
        check(derived === 1, "no glide in flight: the reading position is left alone");
    }

    console.log("\na reply that only showed a working line, compacted once passed");
    {
        const tile = Object.create(SvGlobals.get("SvChatMessageTile").prototype);
        let compacted = false, hasText = false;
        tile.isProgressCompacted = () => compacted;
        tile.hasStickyUserFacingContent = () => hasText;
        tile.isShownInPlace = () => false;
        tile.node = () => ({ parentNode: () => ({ subnodeIsVisible: () => true }), isVisible: () => true });
        check(tile.nodeIsVisible() === true, "not compacted: shown as its node says");
        compacted = true;
        check(tile.nodeIsVisible() === false, "compacted: a re-sync keeps it hidden (it showed again for a moment whenever the list re-synced)");
        hasText = true;
        check(tile.nodeIsVisible() === true, "compacted, but now with something to read: shown");
    }

    console.log("\nthe scrollbar, only while the reader scrolls");
    {
        const v = view();
        const css = {};
        const timers = {};
        let allows = false;
        v.allowsScrollbar = () => allows;
        v.setCssProperty = (k, val) => { css[k] = val; return v; };
        v.addTimeout = (fn, ms, name) => { timers[name] = { fn, ms }; return 1; };
        v.revealScrollbar();
        check(css["scrollbar-color"] === undefined, "a view that shows no scrollbar: untouched");
        allows = true;
        v.didUpdateSlotAllowsScrollbar(false, true);
        check(css["scrollbar-color"] === "transparent transparent", "allowed: its thumb is transparent, so programmatic scrolls (glides, follows) show no bar");
        v.revealScrollbar();
        check(css["scrollbar-color"] === v.scrollbarShownColor() && timers.hideScrollbar && timers.hideScrollbar.ms === v.scrollbarLingerMs(), "the reader scrolls: it shows, and a fade is scheduled");
        timers.hideScrollbar.fn();
        check(css["scrollbar-color"] === "transparent transparent", "after the reader stops: transparent again");
    }

    console.log("\nyour own send, replaced by the host's copy");
    {
        const v = view();
        const echo = attentive({ itemId: "msg-1" });
        const hostCopy = attentive({ itemId: "msg-1" });
        const other = attentive({ itemId: "msg-2" });
        const tile = (n) => ({ node: () => n, element: () => ({ isConnected: true, offsetTop: 900, offsetHeight: 60 }) });
        const tiles = [tile(other), tile(hostCopy)];
        v.contentView = () => ({ subviews: () => tiles, subviewForNode: (n) => tiles.find((t) => t.node() === n) });
        v.tileForNode = (n) => tiles.find((t) => t.node() === n) || null;
        check(v.tileStandingFor(echo) === tiles[1], "the echo's tile is gone: the host's copy (same message id) stands for it");
        check(v.tileStandingFor(attentive({ itemId: "msg-3" })) === null, "a message with another id stands for nothing");
        let anchored = null;
        v.pendingAnchorNode = () => echo;
        v.anchorOnSubview = (t) => { anchored = t; return v; };
        v.actOnArrivals([{ tile: tiles[0], node: other, top: 800, height: 60 }, { tile: tiles[1], node: hostCopy, top: 900, height: 60 }], geo(0));
        check(anchored === tiles[1], "a send held behind narration pins when its replacement appears (it never did: the echo never appears)");
        anchored = null;
        v.pendingAnchorNode = () => null;
        v.actOnArrival = () => v;
        v.actOnArrivals([{ tile: tiles[0], node: other, top: 800, height: 60 }], geo(0));
        check(anchored === null, "another player's message is never pinned");
    }

    console.log("\nanother player's message appearing");
    {
        const arrival = (node) => ({ tile: null, node, top: 2480, height: 80 }); // partly below the screen (1900..2507)
        const run = (state, narrated, node, top) => {
            const v = view(state);
            v.followMarginPx = () => 24;
            v.followsNarration = () => narrated;
            let glided = false;
            v.glideTo = () => { glided = true; return v; };
            v.actOnArrival(Object.assign(arrival(node), top ? { top } : {}), geo(1900, { naturalHeight: 2588 }));
            return { glided, unseen: v.unseenNodes().length };
        };
        const ana = attentive({ nodeIsFollowedWhenShown: () => true, nodeUnseenLabel: () => "New message from Ana" });
        const following = run({}, true, ana);
        check(following.glided && following.unseen === 0, "narration on, following: followed like GM text (one glide), no line");
        const reading = run({ isFollowing: false }, true, ana);
        check(!reading.glided && reading.unseen === 1, "reading elsewhere: no move, the line");
        const quiet = run({}, false, ana);
        check(!quiet.glided && quiet.unseen === 1, "narration off: no move, the line");
        const own = run({}, true, attentive({ nodeIsFollowedWhenShown: () => false }));
        check(!own.glided && own.unseen === 0, "a message that is not another player's: neither");
    }

    console.log("\nnarration decides the motion");
    {
        const withNode = (node) => { const v = view(); v.contentView = () => ({ node: () => node }); return v; };
        const narrated = (b) => ({ conformsToProtocol: (p) => p === SvGlobals.get("SvNarratedContentProtocol"), subviewsFollowNarration: () => b });
        check(withNode(narrated(true)).followsNarration() === true, "narrated here: followed");
        const duck = SvGlobals.get("SvNode").clone();
        duck.subviewsFollowNarration = () => false;
        check(withNode(duck).followsNarration() === true, "a node that does not conform to the protocol is not asked");
        check(SvGlobals.get("SvConversation").prototype.conformsToProtocol(SvGlobals.get("SvNarratedContentProtocol")), "a conversation conforms");
        const off = withNode(narrated(false));
        check(off.followsNarration() === false && off.sendGlides() === false && off.followsReveals() === false && off.bringsArrivalsIntoView() === false,
            "narration off: the send snaps, reveals and arrivals never move the view");
        check(withNode(SvGlobals.get("SvNode").clone()).followsNarration() === true, "content that does not say (no hint): followed, as before");
        const conv = Object.create(SvGlobals.get("SvConversation").prototype);
        const withController = (c) => { conv.narrationController = () => c; return conv.subviewsFollowNarration(); };
        check(withController({ isEnabled: () => true, playsHere: () => true }) === true, "a conversation narrated on this device follows");
        check(withController({ isEnabled: () => false, playsHere: () => true }) === false, "narration turned off: does not");
        check(withController({ isEnabled: () => true, playsHere: () => false }) === false, "narrated only for others (not heard here): does not");
        check(withController(null) === false, "no narration controller: does not");
    }

    console.log("\na picture placed inside a reply, shown");
    {
        const v = view();
        const keys = new Set();
        v.shownPlacedKeys = () => keys;
        let landing = false;
        v.isLanding = () => landing;
        let reveals = 0;
        v.revealPlacedElement = () => { reveals++; return v; };
        v.notePlacedElementShown({}, "pic-1", "Picture");
        check(reveals === 1, "the first time: revealed (followed, or its line)");
        v.notePlacedElementShown({}, "pic-1", "Picture");
        check(reveals === 1, "drawn again (a rebuilt tile, a rewritten value): not announced again");
        landing = true;
        v.notePlacedElementShown({}, "pic-2", "Picture");
        check(reveals === 1 && keys.has("pic-2"), "shown while the view is landing: loading, not news");
    }

    console.log("\n" + pass + " passed, " + fail + " failed");
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
