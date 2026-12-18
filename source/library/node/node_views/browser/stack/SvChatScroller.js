"use strict";

/**
 * @module library.node.node_views.browser.stack
 */

/**
 * @class SvChatScroller
 * @extends ProtoClass
 * @classdesc The one owner of a chat list's scroll position. Every write to
 * scrollTop goes through write(); nothing else may scroll the list, and the
 * browser's own scroll anchoring is off (overflow-anchor: none).
 *
 * Two modes:
 * - following: stick to the bottom of what is shown. It moves the view only
 *   while the host says the list follows growth (narration on).
 * - reading: never move.
 *
 * The user always wins: an upward input (wheel, touch, key, a scrollbar
 * press, a selection) switches to reading in its own handler. Only a user
 * scroll back down to the bottom re-engages following, or "Continue to the
 * latest". A scroll event is ours when it lands where our last write left
 * the view; otherwise it is the user's while their gesture is live, else the
 * browser's (a clamp, a focus), which changes nothing.
 *
 * With narration off (the list does not follow growth), a send puts the
 * sent message at the top: a spacer after the list, sized from layout on
 * every resize, makes the room, and shrinks to 0 as the reply fills the
 * screen. With narration on, a send is content like any other: the view
 * follows to the bottom. Content that changes size above the first visible tile
 * is compensated in the same resize callback (before paint), so nothing seen
 * moves.
 *
 * The host (SvScrollView) supplies element(), tileElements(),
 * followsGrowth(), isRevealing(), replyMark() and setContinueLinkShown(aBool).
 *
 * Outside a real browser (a headless table host runs this code in Node) it
 * is a strict no-op: attach() does nothing and every entry point returns at
 * once, unless a test allows it (SvChatScroller.setAllowsHeadless(true)).
 */
(class SvChatScroller extends ProtoClass {

    static initClass () {
        this.newClassSlot("hasAddedStyleSheet", false);
        this.newClassSlot("allowsHeadless", false); // tests only: run against a fake layout in Node
    }

    /**
     * @description Whether the scroller runs here: in a real browser window
     * (SvPlatform.hasBrowserWindow), or in a test that allows it.
     * @returns {Boolean}
     * @category Environment
     */
    static canRunHere () {
        return this.allowsHeadless() || SvPlatform.hasBrowserWindow();
    }

    initPrototypeSlots () {
        {
            const slot = this.newSlot("host", null); // the SvScrollView (or a test's fake)
            slot.setSlotType("Object");
        }
        {
            const slot = this.newSlot("mode", "following"); // "following" or "reading"
            slot.setSlotType("String");
        }
        {
            const slot = this.newSlot("anchorElement", null); // the tile of your last sent message
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("expectedSend", null); // { find, until }: your sent message, not shown yet when the send was asked
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("anchorTop", null); // its top in the content, as last measured: outlives its tile
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("lastWritten", null); // the scrollTop the browser applied after our last write
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("lastScrollTop", 0);
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("rest", null); // { top, height }: where we, or the user, last left the view
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("spring", null); // SvChatScroller.newSpring(): kind, why, position, velocity, remainder, shown
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("spacerElement", null);
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("spacerHeight", 0); // what we set; never measured back
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("hold", null); // { element, top }: the first visible tile and its top in the content
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("userScrollUntil", 0); // the user's gesture (and the scrolls it set off) is live until then
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("isHeldByTap", false); // a tap on content (a button, a choice) holds the view until the next reveal
            slot.setSlotType("Boolean");
        }
        {
            const slot = this.newSlot("tapReplyMark", null); // the host's reply mark when the tap began: a reply shown whole since ends the hold
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("pointerWasInside", false); // the last pointer press was in this list: unfocused keys scroll it
            slot.setSlotType("Boolean");
        }
        {
            const slot = this.newSlot("isPointerDownInList", false); // a press in the list not yet released: its scrolls are the user's
            slot.setSlotType("Boolean");
        }
        {
            const slot = this.newSlot("touchY", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("landingUntil", 0); // after opening: pin to the bottom while the content builds
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("observers", null); // [ResizeObserver, MutationObserver]
            slot.setSlotType("Array");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("listeners", null); // [[target, name, fn]]
            slot.setSlotType("Array");
            slot.setAllowsNullValue(true);
        }
    }

    // --- thresholds ---

    /**
     * @description How close to the bottom counts as at the bottom.
     * @returns {Number} px
     * @category Thresholds
     */
    atBottomPx () {
        return 4;
    }

    /**
     * @description How far a spring may go, in screens, before it is a snap instead.
     * @returns {Number}
     * @category Thresholds
     */
    snapScreens () {
        return 2; // a spring farther than this many screens snaps instead
    }

    /**
     * @description How long the scrollbar stays after the last user input.
     * @returns {Number} ms
     * @category Thresholds
     */
    scrollbarLingerMs () {
        return 800;
    }

    /**
     * @description How long after a user input (or a user scroll) scroll events are the user's.
     * @returns {Number} ms
     * @category Thresholds
     */
    gestureLiveMs () {
        return 300; // scroll events this long after a user input (or a user scroll) are the user's
    }

    /**
     * @description The spring's constants, per 60 Hz step (use-stick-to-bottom's).
     * @returns {Object} { damping, stiffness, mass }
     * @category Thresholds
     */
    springConstants () {
        return { damping: 0.7, stiffness: 0.05, mass: 1.25 }; // use-stick-to-bottom's
    }

    // --- attaching ---

    /**
     * @description The scrolling element (the host's).
     * @returns {Element}
     * @category Lifecycle
     */
    element () {
        return this.host().element();
    }

    /**
     * @description The field recorder.
     * @returns {SvScrollTrace}
     * @category Lifecycle
     */
    trace () {
        return SvScrollTrace.shared();
    }

    /**
     * @description Starts observing the list and its input. Raw passive
     * listeners: a framework-internal exception to the event-listener
     * classes (they only read the input; nothing is dispatched).
     * @returns {SvChatScroller}
     * @category Lifecycle
     */
    attach () {
        if (!SvChatScroller.canRunHere()) {
            return this; // not attached: every entry point is a no-op
        }
        const e = this.element();
        e.classList.add("SvChatScroll");
        this.setSpacerElement(this.newSpacer());
        this.setListeners([]);
        ["scroll", "wheel", "touchstart", "touchmove"].forEach(name => this.listen(e, name));
        ["keydown", "pointerdown", "pointerup", "pointercancel", "selectionchange"].forEach(name => this.listen(e.ownerDocument, name)); // keys scroll the list without focus in it
        this.startObservers();
        SvChatScroller.addStyleSheetOnce();
        return this;
    }

    /**
     * @description Adds a passive listener, remembered for detach().
     * @param {EventTarget} target
     * @param {String} name
     * @returns {SvChatScroller}
     * @category Lifecycle
     */
    listen (target, name) {
        const fn = (event) => this[this.handlerNames()[name]](event);
        target.addEventListener(name, fn, { passive: true });
        this.listeners().push([target, name, fn]);
        return this;
    }

    /**
     * @description The method that handles each event.
     * @returns {Object} event name -> method name
     * @category Lifecycle
     */
    handlerNames () {
        return { scroll: "onScrollEvent", wheel: "onWheelEvent", touchstart: "onTouchStartEvent", touchmove: "onTouchMoveEvent",
            keydown: "onKeyDownEvent", pointerdown: "onPointerDownEvent", pointerup: "onPointerUpEvent", pointercancel: "onPointerUpEvent",
            selectionchange: "onSelectionChangeEvent" };
    }

    /**
     * @description Makes the spacer: after the list, before the continue link.
     * @returns {Element}
     * @category Spacer
     */
    newSpacer () {
        const spacer = this.element().ownerDocument.createElement("div");
        spacer.className = "SvChatScrollSpacer";
        spacer.style.height = "0px";
        this.element().insertBefore(spacer, this.element().children[1] || null); // after the list, before the continue link
        return spacer;
    }

    /**
     * @description Observes the list, its tiles and the viewport for size changes, and the list for tiles coming and going.
     * @returns {SvChatScroller}
     * @category Lifecycle
     */
    startObservers () {
        if (typeof ResizeObserver === "undefined") {
            return this;
        }
        const content = this.element().firstElementChild;
        if (!content) {
            return this; // no list yet: nothing to observe
        }
        const resize = new ResizeObserver(() => this.onLayoutChanged("resize"));
        const mutation = new MutationObserver((records) => this.onTilesChanged(records));
        resize.observe(this.element());
        resize.observe(content);
        mutation.observe(content, { childList: true });
        this.setObservers([resize, mutation]);
        return this.observeTiles();
    }

    /**
     * @description Observes every tile now in the list (observing one again is a no-op).
     * @returns {SvChatScroller}
     * @category Lifecycle
     */
    observeTiles () {
        const resize = this.observers()[0];
        this.host().tileElements().forEach(tile => resize.observe(tile)); // re-observing is a no-op
        return this;
    }

    /**
     * @description Tiles came or went: a removed tile is unobserved, new ones observed.
     * @param {Array<MutationRecord>} records
     * @returns {SvChatScroller}
     * @category Lifecycle
     */
    onTilesChanged (records) {
        const resize = this.observers()[0];
        records.forEach(r => r.removedNodes.forEach(node => {
            if (node.nodeType === 1 && !node.isConnected) {
                resize.unobserve(node); // a retired tile is not kept alive by the observer
            }
        }));
        return this.observeTiles();
    }

    /**
     * @description Whether attach() ran here (it does nothing outside a real browser) and detach() has not.
     * @returns {Boolean}
     * @category Lifecycle
     */
    isAttached () {
        return this.listeners() !== null;
    }

    /**
     * @description Stops everything attach() started and takes away what it added: listeners, observers, the spring, the scrollbar timer and class, the spacer.
     * @returns {SvChatScroller}
     * @category Lifecycle
     */
    detach () {
        if (!this.isAttached()) {
            return this;
        }
        (this.observers() || []).forEach(o => o.disconnect());
        this.listeners().forEach(([target, name, fn]) => target.removeEventListener(name, fn, { passive: true }));
        this.stopSpring("detach");
        this.clearTimeoutNamed("scrollbarLinger");
        this.element().classList.remove("SvChatScroll", "sv-user-scrolling");
        if (this.spacerElement()) {
            this.spacerElement().remove();
            this.setSpacerElement(null);
        }
        this.setSpacerHeight(0);
        this.setObservers(null);
        this.setListeners(null);
        return this;
    }

    /**
     * @description The list's rules: no browser anchoring, no smooth scrolling, the scrollbar shown only while the user scrolls.
     * @returns {undefined}
     * @category Lifecycle
     */
    static addStyleSheetOnce () {
        if (this.hasAddedStyleSheet() || typeof SvWebDocument === "undefined") {
            return;
        }
        this.setHasAddedStyleSheet(true);
        SvWebDocument.shared().addStyleSheetString(`
            .SvChatScroll { overflow-anchor: none; scroll-behavior: auto; scrollbar-width: thin; scrollbar-color: transparent transparent; transition: scrollbar-color 0.3s; }
            .SvChatScroll.sv-user-scrolling { scrollbar-color: var(--sv-text-dim) transparent; }
            .SvChatScrollSpacer { flex: none; pointer-events: none; }
        `);
    }

    // --- the explicit API ---

    /**
     * @description A conversation was opened or resumed: land at the bottom,
     * instantly, and keep landing while its content builds.
     * @returns {SvChatScroller}
     * @category API
     */
    didOpen () {
        if (!this.isAttached()) {
            return this;
        }
        this.stopSpring("open");
        this.releaseTapHold("open");
        this.setExpectedSend(null);
        this.setAnchorElement(null);
        this.setAnchorTop(null);
        this.setSpacerTo(0);
        this.setHold(null);
        this.changeMode("following", "open");
        this.setLandingUntil(performance.now() + 1000);
        this.trace().record("open", {});
        return this.onLayoutChanged("open");
    }

    /**
     * @description You sent a message: it goes to the top of the view once
     * (spring, or a snap from far away), and the list follows from there.
     * @param {Element} tileElement
     * @returns {SvChatScroller}
     * @category API
     */
    didSendOwnMessage (tileElement) {
        if (!this.isAttached()) {
            return this;
        }
        this.setLandingUntil(0);
        this.setExpectedSend(null);
        this.releaseTapHold("send");
        this.changeMode("following", "send");
        const pins = !this.host().followsGrowth();
        this.trace().record("send", { pins: pins });
        if (!pins) {
            return this.sendWhileFollowingGrowth();
        }
        this.setAnchorElement(tileElement);
        this.setAnchorTop(null);
        const g = this.layoutPass("send"); // sizes the spacer first
        return g ? this.springTo("anchor", "send", g) : this;
    }

    /**
     * @description A send while the list follows growth (narration on): no
     * pin and no spacer; your message is content like any other, and the
     * view follows to the bottom (from reading too: the send follows again).
     * @returns {SvChatScroller}
     * @category API
     */
    sendWhileFollowingGrowth () {
        this.releaseAnchor("send");
        const g = this.layoutPass("send");
        return g ? this.springTo("bottom", "send", g) : this;
    }

    /**
     * @description Lets go of your sent message's pin: the spacer it made
     * then only shrinks, as content grows, so nothing jumps.
     * @param {String} why
     * @returns {SvChatScroller}
     * @category API
     */
    releaseAnchor (why) {
        if (this.anchorElement() || this.anchorTop() !== null) {
            this.trace().record("anchor", { released: true, why: why });
            this.setAnchorElement(null);
            this.setAnchorTop(null);
        }
        return this;
    }

    /**
     * @description You sent a message, which may not be shown yet (a guest's
     * own message can appear only when the host's copy of it does): find()
     * returns its tile's element, or null while it is not shown. Shown now,
     * the send goes ahead; otherwise each layout pass asks again (its tile
     * appearing resizes the list) until it shows or expectSendMs() passes.
     * @param {Function} find - () => Element|null
     * @returns {SvChatScroller}
     * @category API
     */
    expectOwnMessage (find) {
        if (!this.isAttached()) {
            return this;
        }
        const element = find();
        this.trace().record("sendAsked", { shown: !!element });
        if (element || this.host().followsGrowth()) { // following growth: nothing to wait for, no pin
            this.setExpectedSend(null);
            return this.didSendOwnMessage(element);
        }
        this.setExpectedSend({ find: find, until: performance.now() + this.expectSendMs() });
        return this;
    }

    /**
     * @description Stops waiting for a sent message to show (the user went
     * elsewhere first): when it shows, nothing moves.
     * @param {String} why
     * @returns {SvChatScroller}
     * @category API
     */
    cancelExpectedSend (why) {
        if (this.expectedSend()) {
            this.setExpectedSend(null);
            this.trace().record("sendShown", { cancelled: why });
        }
        return this;
    }

    /**
     * @description How long a sent message not yet shown is waited for.
     * @returns {Number} ms
     * @category Thresholds
     */
    expectSendMs () {
        return 10000;
    }

    /**
     * @description In a layout pass: the sent message we wait for has shown
     * up (the send goes ahead: true), or the wait is over.
     * @returns {Boolean} whether the send went ahead
     * @category API
     */
    sendIfExpectedShown () {
        const expected = this.expectedSend();
        if (!expected) {
            return false;
        }
        if (this.host().followsGrowth()) {
            this.setExpectedSend(null); // narration came on: no pin to wait for
            return false;
        }
        const element = expected.find();
        if (!element && performance.now() < expected.until) {
            return false;
        }
        this.setExpectedSend(null);
        this.trace().record("sendShown", { shown: !!element });
        if (element) {
            this.didSendOwnMessage(element);
        }
        return !!element;
    }

    /**
     * @description "Continue to the latest": spring to the bottom, then follow.
     * @returns {SvChatScroller}
     * @category API
     */
    continueToLatest () {
        if (!this.isAttached()) {
            return this;
        }
        this.releaseTapHold("continue");
        this.cancelExpectedSend("continue");
        this.changeMode("following", "continue");
        return this.springTo("bottom", "continue");
    }

    /**
     * @description Content is about to be inserted (or hidden) above the
     * view: run it, then compensate at once so nothing seen moves.
     * @param {Function} fn
     * @returns {*} fn's result
     * @category API
     */
    willInsertAbove (fn) {
        const hold = this.hold();
        if (this.isAttached() && (!hold || !hold.element.isConnected)) {
            const g = this.measure();
            if (g.client > 0) {
                this.rememberHold(g); // what is at the top before the change, so it can stay there
            }
        }
        const result = fn();
        if (this.isAttached()) {
            this.onLayoutChanged("insertAbove");
        }
        return result;
    }

    /**
     * @description Whether the user's scroll gesture is live.
     * @returns {Boolean}
     * @category API
     */
    isUserScrolling () {
        return performance.now() <= this.userScrollUntil();
    }

    /**
     * @description Whether growth moves the view now: following, the host says it follows growth, and no tap holds it.
     * @returns {Boolean}
     * @category Modes
     */
    isFollowingGrowth () {
        return this.mode() === "following" && this.host().followsGrowth() && !this.isHeldByTap();
    }

    // --- the tap hold ---

    /**
     * @description A tap on content (a button, a choice, a link) while
     * nothing is being revealed holds the view where it is: what changes
     * below the thing you tapped (its result, what it shows meanwhile, the
     * next reply's first placeholder) is not followed. The next reveal releases it, as do a send, "Continue
     * to the latest" and a scroll back to the bottom. A reply being revealed
     * is never interrupted: a tap then holds nothing.
     * @param {String} why
     * @returns {SvChatScroller}
     * @category Tap Hold
     */
    holdForTap (why) {
        if (!this.isHeldByTap() && !this.host().isRevealing()) {
            this.setIsHeldByTap(true);
            this.setTapReplyMark(this.host().replyMark());
            if (this.spring() && this.spring().kind === "bottom") {
                this.stopSpring("tap"); // a follow; your own send's snap still finishes
            }
            this.trace().record("hold", { on: true, why: why });
        }
        return this;
    }

    /**
     * @description Ends a tap hold (see holdForTap).
     * @param {String} why
     * @returns {SvChatScroller}
     * @category Tap Hold
     */
    releaseTapHold (why) {
        if (this.isHeldByTap()) {
            this.setIsHeldByTap(false);
            this.trace().record("hold", { on: false, why: why });
        }
        return this;
    }

    /**
     * @description Sets the mode, tracing the change and its cause.
     * @param {String} mode - "following" or "reading"
     * @param {String} cause
     * @returns {SvChatScroller}
     * @category Modes
     */
    changeMode (mode, cause) {
        if (this.mode() !== mode) {
            this.trace().record("mode", { from: this.mode(), to: mode, cause: cause });
            this.setMode(mode);
        }
        return this;
    }

    // --- measuring ---

    /**
     * @description One read phase: the scroller's numbers, and where the
     * hold and anchor tiles are in the content (positions that scrolling
     * does not change, so an unprocessed user scroll is never mistaken for
     * content moving).
     * @returns {Object}
     * @category Measuring
     */
    measure () {
        const e = this.element();
        const g = { top: e.scrollTop, client: e.clientHeight, height: e.scrollHeight, viewTop: e.getBoundingClientRect().top };
        g.holdTop = this.contentTopOf(this.hold() ? this.hold().element : null, g);
        g.anchorTop = this.measuredAnchorTop(g);
        return g;
    }

    /**
     * @description Your sent message's top in the content. Remembered, so a
     * tile that is replaced (a local copy of the message, swapped for the
     * saved one) or hidden does not lose it: the spacer must keep
     * draining, or the room it made stays as a gap at the bottom.
     * @param {Object} g - measure()'s first numbers
     * @returns {Number|null}
     * @category Measuring
     */
    measuredAnchorTop (g) {
        const top = this.contentTopOf(this.anchorElement(), g);
        if (top !== null) {
            this.setAnchorTop(top);
        } else if (this.anchorElement() && this.anchorTop() !== null) {
            this.trace().record("anchor", { lost: true, top: Math.round(this.anchorTop()) });
            this.setAnchorElement(null); // gone: its last top stands in
        }
        return this.anchorTop();
    }

    /**
     * @description A shown element's top in content coordinates, or null.
     * @param {Element|null} element
     * @param {Object} g - measure()'s first numbers
     * @returns {Number|null}
     * @category Measuring
     */
    contentTopOf (element, g) {
        if (!element || !element.isConnected) {
            return null;
        }
        const r = element.getBoundingClientRect();
        return r.height > 0 ? r.top - g.viewTop + g.top : null;
    }

    /**
     * @description The scrollTop at the bottom.
     * @param {Object} g - measure()
     * @returns {Number}
     * @category Measuring
     */
    bottomOf (g) {
        return Math.max(0, g.height - g.client);
    }

    /**
     * @description Whether the view is at the bottom (within atBottomPx).
     * @param {Object} g - measure()
     * @returns {Boolean}
     * @category Measuring
     */
    isAtBottom (g) {
        return this.bottomOf(g) - g.top <= this.atBottomPx();
    }

    /**
     * @description The tile showing at content position y (the viewport
     * top), or the first one below it when y falls in the gap between two
     * tiles, and its top; searching up from the last tile: the reader is
     * usually near the end.
     * @param {Object} g - measure(), taken at the current scroll position
     * @param {Number} y
     * @returns {Object|null} { element, top }
     * @category Measuring
     */
    tileAt (g, y) {
        const tiles = this.host().tileElements();
        let below = null;
        for (let i = tiles.length - 1; i >= 0; i--) {
            const r = tiles[i].getBoundingClientRect();
            const top = r.top - g.viewTop + g.top;
            if (r.height > 0 && top <= y) {
                return top + r.height > y ? { element: tiles[i], top: top } : below;
            }
            below = r.height > 0 ? { element: tiles[i], top: top } : below;
        }
        return below;
    }

    // --- the layout pass ---

    /**
     * @description Runs on every resize (of the list, a tile or the
     * viewport) and after explicit changes: compensate for change above the
     * view, size the spacer, then land, follow or hold.
     * @param {String} reason
     * @returns {SvChatScroller}
     * @category Layout
     */
    onLayoutChanged (reason) {
        if (!this.sendIfExpectedShown()) { // a send that went ahead has run its own pass
            this.layoutPass(reason);
        }
        return this;
    }

    /**
     * @description The pass itself, in one read phase then one write phase
     * (no read after a write): returns the geometry as the pass left it, so
     * a caller can go on without measuring again, or null when the list is
     * hidden (another tab, a closed pane: nothing shown, nothing to keep).
     * @param {String} reason
     * @returns {Object|null}
     * @category Layout
     */
    layoutPass (reason) {
        if (this.host().followsGrowth()) {
            this.releaseAnchor("following"); // narration on: nothing is pinned (a pin from before it came on is let go)
        }
        const g = this.measure();
        if (g.client === 0) {
            return null;
        }
        const shift = this.holdShift(g);
        const clamp = this.clampUndone(g);
        this.shiftLostAnchor(g, shift); // before the spacer is sized from it
        const spacer = this.wantedSpacer(g);
        const height = g.height + spacer - this.spacerHeight();
        this.trace().record("layout", { why: reason, h: g.height, c: g.client, top: Math.round(g.top), shift: shift || undefined, clamp: clamp || undefined });
        const bottom = Math.max(0, height - g.client);
        const top = this.isLanding() ? bottom : Math.min(g.top + shift + clamp, bottom);
        const hold = this.tileAt(g, top); // the last read: writes follow
        this.setSpacerTo(spacer);
        if (this.spring()) {
            this.spring().shiftBy(shift); // content moved under it; a clamp did not move where it was going
        }
        const after = Object.assign(g, { height: height });
        const applied = Math.abs(top - g.top) >= 1 ? this.write(top, this.isLanding() ? "land" : "compensate:" + (clamp ? "clamp" : reason), after) : g.top;
        this.setHold(hold);
        this.settle(Object.assign(after, { top: applied }));
        return after;
    }

    /**
     * @description Content above the view changed size while your message's
     * tile is gone (replaced): its remembered top moves with it, before the
     * spacer is sized from that top.
     * @param {Object} g - measure()
     * @param {Number} shift
     * @returns {SvChatScroller}
     * @category Layout
     */
    shiftLostAnchor (g, shift) {
        if (shift && !this.anchorElement() && this.anchorTop() !== null) {
            this.setAnchorTop(this.anchorTop() + shift);
            g.anchorTop = this.anchorTop();
        }
        return this;
    }

    /**
     * @description How far the browser pulled the view up by clamping it:
     * the content got shorter below and the view now sits above where we (or
     * the user) left it, with no gesture. That happens in layout, before this
     * pass can regrow the spacer; undoing it here, in the same frame, means
     * it is never painted.
     * @param {Object} g - measure()
     * @returns {Number} px to move back down
     * @category Layout
     */
    clampUndone (g) {
        const rest = this.rest();
        if (!rest || this.isUserScrolling() || g.height >= rest.height || g.top >= rest.top - 0.5) {
            return 0;
        }
        return rest.top - g.top;
    }

    /**
     * @description Whether the chat was just opened and is still landing at the bottom.
     * @returns {Boolean}
     * @category Layout
     */
    isLanding () {
        return performance.now() < this.landingUntil();
    }

    /**
     * @description How far content above the view moved the tile at its top since the last pass.
     * @param {Object} g - measure()
     * @returns {Number} px
     * @category Layout
     */
    holdShift (g) {
        const hold = this.hold();
        if (g.holdTop === null || !hold) {
            return 0;
        }
        const shift = g.holdTop - hold.top; // content above it changed size
        return Math.abs(shift) >= 1 ? shift : 0;
    }

    /**
     * @description After a pass: follow growth if we are following, and
     * show or hide the continue link.
     * @param {Object} g - measure(), with top as it now is
     * @returns {SvChatScroller}
     * @category Layout
     */
    settle (g) {
        if (this.isHeldByTap() && this.host().isRevealing()) {
            this.releaseTapHold("reveal");
        } else if (this.isHeldByTap() && this.host().replyMark() !== this.tapReplyMark()) {
            this.releaseTapHold("replyShown"); // a reply finished or was shown whole (a voice that failed reveals all at once)
        }
        if (this.isFollowingGrowth() && !this.spring() && this.bottomOf(g) - g.top >= 2) { // not a sub-pixel rounding of the anchor
            this.springTo("bottom", "follow", g);
        }
        return this.updateContinueLink(g);
    }

    /**
     * @description Remembers the tile at the viewport top (from a measure
     * taken before any write in this pass) for the next compensation.
     * @param {Object} g - measure(), at the current scroll position
     * @returns {SvChatScroller}
     * @category Layout
     */
    rememberHold (g) {
        this.setHold(this.tileAt(g, g.top));
        return this;
    }

    // --- the spacer ---

    /**
     * @description The spacer is exactly the room your sent message needs to
     * sit at the top: the viewport height less everything from the message
     * to the end of the content. Measured each pass, so it cannot drift.
     * With no message it only shrinks, to what the view's position needs;
     * while a tap holds the view it also keeps that room, so what shrinks
     * below the thing you tapped (a choice collapsing to its answer) cannot
     * pull the view.
     * @param {Object} g - measure()
     * @returns {Number} its height
     * @category Spacer
     */
    wantedSpacer (g) {
        const keep = this.spacerToKeepPlace(g);
        const base = g.anchorTop === null ? Math.min(this.spacerHeight(), keep)
            : Math.max(0, Math.ceil(g.client - (g.height - this.spacerHeight() - g.anchorTop)));
        return this.isHeldByTap() ? Math.max(base, keep) : base;
    }

    /**
     * @description The spacer that keeps the view where it was left (before
     * any clamp): the end of the view less the content without the spacer.
     * @param {Object} g - measure()
     * @returns {Number}
     * @category Spacer
     */
    spacerToKeepPlace (g) {
        const top = this.rest() ? this.rest().top : g.top;
        return Math.max(0, Math.ceil(top + g.client - (g.height - this.spacerHeight())));
    }

    /**
     * @description Writes the spacer's height (tracked, never measured back).
     * @param {Number} px
     * @returns {SvChatScroller}
     * @category Spacer
     */
    setSpacerTo (px) {
        if (px !== this.spacerHeight()) {
            this.trace().record("spacer", { from: this.spacerHeight(), to: px });
            this.setSpacerHeight(px);
            this.spacerElement().style.height = px + "px";
        }
        return this;
    }

    // --- writing ---

    /**
     * @description THE write: sets scrollTop to the target clamped as the
     * browser will clamp it (from the geometry in hand: reading it back after
     * the write would force a layout), and remembers it, so the scroll event
     * it causes is recognised as ours (within a pixel of rounding).
     * @param {Number} top
     * @param {String} reason
     * @param {Object} g - the geometry as it is now (its height and client)
     * @returns {Number} the applied scrollTop
     * @category Writing
     */
    write (top, reason, g) {
        const applied = Math.max(0, Math.min(top, this.bottomOf(g))); // the browser's own clamp, computed: reading it back would force layout
        const from = this.lastScrollTop();
        this.element().scrollTop = applied;
        this.setLastWritten(applied);
        this.setLastScrollTop(applied);
        this.setRest({ top: applied, height: g.height });
        const caller = reason.startsWith("spring:") ? undefined : this.trace().callerSummary(1); // a stack per spring frame cost dev ~60/s
        this.trace().record("write", { from: Math.round(from), to: Math.round(applied), target: Math.round(top), why: reason, caller: caller });
        return applied;
    }

    // --- the spring ---

    /**
     * @description Moves toward a target that is re-read every frame: the
     * anchor (your sent message's top) or the bottom. Snaps when the target
     * is more than snapScreens() away.
     * @param {String} kind - "anchor" or "bottom"
     * @param {String} reason
     * @param {Object} [geometry]
     * @returns {SvChatScroller}
     * @category Spring
     */
    springTo (kind, reason, geometry) {
        const g = geometry || this.measure();
        const target = this.springTarget(kind, g);
        if (target === null) {
            return this;
        }
        if (Math.abs(target - g.top) > g.client * this.snapScreens()) {
            this.stopSpring("snap");
            const hold = this.tileAt(g, target); // read before the write
            this.write(target, reason + ":snap", g);
            this.setHold(hold);
            return this;
        }
        const old = this.spring();
        this.setLastWritten(old ? this.lastWritten() : g.top); // the spring's baseline: a frame that finds the view elsewhere stops
        this.setSpring(SvChatScroller.newSpring(kind, reason, g.top, old ? old.velocity : 0));
        this.trace().record("spring", { phase: "start", kind: kind, why: reason, from: Math.round(g.top), target: Math.round(target) });
        return old ? this : this.requestFrame();
    }

    /**
     * @description Where a spring of this kind is going now: your message's top, or the bottom.
     * @param {String} kind
     * @param {Object} g - measure()
     * @returns {Number|null}
     * @category Spring
     */
    springTarget (kind, g) {
        if (kind === "anchor") {
            return g.anchorTop === null ? null : Math.min(g.anchorTop, this.bottomOf(g));
        }
        return this.bottomOf(g);
    }

    /**
     * @description Asks for the next spring frame.
     * @returns {SvChatScroller}
     * @category Spring
     */
    requestFrame () {
        requestAnimationFrame((now) => this.onFrame(now));
        return this;
    }

    /**
     * @description One spring frame: stop if something else moved the view,
     * else integrate toward the re-read target (frame-rate independent) and
     * write.
     * @param {Number} now
     * @returns {SvChatScroller}
     * @category Spring
     */
    onFrame (now) {
        const spring = this.spring();
        if (!spring) {
            return this;
        }
        const g = this.measure();
        if (g.client === 0) {
            return this.stopSpring("hidden"); // the pane was hidden mid-spring: nothing is shown to move
        }
        if (this.lastWritten() !== null && Math.abs(g.top - this.lastWritten()) >= 1) {
            if (!this.springSurvivesLayoutMove(spring)) {
                return this.stopSpring("moved"); // something else moved the view: never fight it
            }
            this.trace().record("spring", { phase: "rebase", kind: spring.kind, from: Math.round(spring.shown), to: Math.round(g.top) });
            spring.rebase(g.top); // layout moved it (a clamp, a replaced tile): carry on from here
        }
        const target = this.springTarget(spring.kind, g);
        const arrived = target === null || this.stepSpring(spring, target, now);
        const top = arrived ? (target === null ? g.top : target) : spring.shown;
        const hold = this.tileAt(g, top); // read before the write
        g.top = this.write(top, (arrived ? "arrive:" : "spring:") + spring.why, g);
        this.setHold(hold);
        if (arrived) {
            this.stopSpring("arrived");
        } else {
            this.requestFrame();
        }
        return this.settle(g);
    }

    /**
     * @description Whether a spring carries on when layout, not the user,
     * moved the view under it (the user's input stops a spring in its own
     * handler). A send's spring does when nothing else would finish the
     * send: while following growth, the follow spring settle() starts takes
     * over (the spacer makes the bottom your message's top); with narration
     * off nothing does, and a message swapped for its saved
     * copy (content shrinks, the browser clamps) left it short of the top.
     * @param {Object} spring
     * @returns {Boolean}
     * @category Spring
     */
    springSurvivesLayoutMove (spring) {
        return spring.kind === "anchor" && !this.isFollowingGrowth() && !this.isUserScrolling();
    }

    /**
     * @description Advances the spring to now; true when it has arrived.
     * @returns {Boolean}
     * @category Spring
     */
    stepSpring (spring, target, now) {
        const k = this.springConstants();
        const step = this.springStepMs();
        spring.remainder += Math.min(100, Math.max(0, now - spring.time)); // a stalled frame catches up at most 100 ms
        spring.time = now;
        while (spring.remainder >= step) {
            spring.previous = spring.position;
            spring.velocity = (k.damping * spring.velocity + k.stiffness * (target - spring.position)) / k.mass;
            spring.position += spring.velocity;
            spring.remainder -= step;
        }
        spring.shown = spring.previous + (spring.position - spring.previous) * (spring.remainder / step);
        return Math.abs(target - spring.position) < 0.5 && Math.abs(spring.velocity) < 0.5;
    }

    /**
     * @description The spring's fixed step: its constants are per 60 Hz
     * step, whatever the display's rate.
     * @returns {Number} ms
     * @category Spring
     */
    springStepMs () {
        return 1000 / 60;
    }

    /**
     * @description A spring's state: whole fixed steps (position, velocity)
     * plus the time not yet stepped (remainder); what is shown is
     * interpolated between the last two steps, so any frame rate draws the
     * same curve at the same moments.
     * @param {String} kind - "anchor" or "bottom"
     * @param {String} why
     * @param {Number} top - where it starts
     * @param {Number} velocity
     * @returns {Object}
     * @category Spring
     */
    static newSpring (kind, why, top, velocity) {
        return {
            kind: kind, why: why, position: top, previous: top, shown: top, velocity: velocity, remainder: 0, time: performance.now(),
            shiftBy (px) {
                this.position += px;
                this.previous += px;
                this.shown += px;
            },
            rebase (top) {
                this.position = top;
                this.previous = top;
                this.shown = top;
            }
        };
    }

    /**
     * @description Stops the spring, tracing why.
     * @param {String} why
     * @returns {SvChatScroller}
     * @category Spring
     */
    stopSpring (why) {
        if (this.spring()) {
            this.trace().record("spring", { phase: "stop", kind: this.spring().kind, why: why });
            this.setSpring(null);
        }
        return this;
    }

    // --- input: the user's intent ---

    /**
     * @description A wheel: up is reading at once; down keeps the mode (a scroll to the bottom re-engages following).
     * @param {WheelEvent} event
     * @returns {SvChatScroller}
     * @category Input
     */
    onWheelEvent (event) {
        if (!event.deltaY) {
            return this; // a sideways swipe, a pinch: not a vertical scroll
        }
        return this.userInput("wheel", event.deltaY < 0 ? "up" : "down");
    }

    /**
     * @description A finger down: where it is, so its moves have a direction.
     * @param {TouchEvent} event
     * @returns {SvChatScroller}
     * @category Input
     */
    onTouchStartEvent (event) {
        this.setTouchY(event.touches[0] ? event.touches[0].clientY : null);
        return this;
    }

    /**
     * @description A finger moving: down scrolls up (reading).
     * @param {TouchEvent} event
     * @returns {SvChatScroller}
     * @category Input
     */
    onTouchMoveEvent (event) {
        const y = event.touches[0] ? event.touches[0].clientY : null;
        const last = this.touchY();
        this.setTouchY(y);
        if (y === null || last === null || Math.abs(y - last) < 1) {
            return this;
        }
        return this.userInput("touch", y > last ? "up" : "down"); // a finger moving down scrolls up
    }

    /**
     * @description A key, heard at the document: a navigation key scrolls
     * this list when it is the key's scroll target (focus in the list, or
     * on the page after a press in the list); Enter on something in the
     * list activates it (a tap). Keys typed into an editable field count
     * for neither.
     * @param {KeyboardEvent} event
     * @returns {SvChatScroller}
     * @category Input
     */
    onKeyDownEvent (event) {
        if (event.defaultPrevented || this.isEditableTarget(event.target) || !this.isKeyTarget(event.target)) {
            return this; // handled already (a list's own keyboard navigation), or typed into a field
        }
        const isControl = this.isControlTarget(event.target);
        if ((event.key === "Enter" || (isControl && event.key === " ")) && event.target && this.element().contains(event.target)) {
            return this.holdForTap("key"); // activating something in the list (a button, a choice) is a tap
        }
        if (isControl) {
            return this; // arrows on a focused control move within it, not the list
        }
        const dir = this.keyDirections()[event.key === " " && event.shiftKey ? "ShiftSpace" : event.key];
        return dir ? this.userInput("key", dir) : this;
    }

    /**
     * @description Which way each navigation key scrolls.
     * @returns {Object} key -> "up" or "down"
     * @category Input
     */
    keyDirections () {
        return { PageUp: "up", ArrowUp: "up", Home: "up", ShiftSpace: "up", PageDown: "down", ArrowDown: "down", End: "down", " ": "down" };
    }

    /**
     * @description Whether keys typed here belong to a field, not the page.
     * @param {Element} target
     * @returns {Boolean}
     * @category Input
     */
    isEditableTarget (target) {
        return !!(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || "")));
    }

    /**
     * @description Whether the focused element is a control: a button, a
     * link, or something with an interactive role. Space activates it and
     * arrows move within it.
     * @param {Element} target
     * @returns {Boolean}
     * @category Input
     */
    isControlTarget (target) {
        if (!target || !target.tagName) {
            return false;
        }
        const role = target.getAttribute ? target.getAttribute("role") : null;
        return /^(BUTTON|A|SUMMARY)$/.test(target.tagName) || /^(button|link|checkbox|radio|option|menuitem|switch|tab|slider)$/.test(role || "");
    }

    /**
     * @description Whether a key pressed with this focus scrolls this list:
     * focus inside it, or on the page itself after the last press was in it.
     * @param {Element} target
     * @returns {Boolean}
     * @category Input
     */
    isKeyTarget (target) {
        const doc = this.element().ownerDocument;
        if (target && this.element().contains(target)) {
            return true;
        }
        return (!target || target === doc.body || target === doc.documentElement) && this.pointerWasInside();
    }

    /**
     * @description A press, heard at the document: on this list's scrollbar
     * it is reading; on its content, a tap (holds the view); anywhere,
     * it says where unfocused keys will scroll.
     * @param {PointerEvent} event
     * @returns {SvChatScroller}
     * @category Input
     */
    onPointerDownEvent (event) {
        const e = this.element();
        this.setPointerWasInside(e.contains(event.target));
        this.setIsPointerDownInList(this.pointerWasInside());
        if (event.target === e && event.offsetX >= e.clientWidth) {
            return this.userInput("scrollbar", "up");
        }
        return this.pointerWasInside() ? this.holdForTap("pointer") : this;
    }

    /**
     * @description The press ended (or was cancelled).
     * @returns {SvChatScroller}
     * @category Input
     */
    onPointerUpEvent () {
        this.setIsPointerDownInList(false);
        return this;
    }

    /**
     * @description Selecting text in the list is reading: nothing moves under the selection.
     * @returns {SvChatScroller}
     * @category Input
     */
    onSelectionChangeEvent () {
        const s = this.element().ownerDocument.getSelection();
        if (s && !s.isCollapsed && this.element().contains(s.anchorNode)) {
            this.changeMode("reading", "selection");
        }
        return this;
    }

    /**
     * @description A user scroll input: the user wins at once. Upward means
     * reading; either way the spring stops and the scrollbar shows.
     * @param {String} source
     * @param {String} dir - "up" or "down"
     * @returns {SvChatScroller}
     * @category Input
     */
    userInput (source, dir) {
        this.setLandingUntil(0);
        this.setLastWritten(null);
        this.stopSpring("user");
        this.markUserScrolling();
        if (dir === "up") {
            this.cancelExpectedSend("scrolledUp"); // you went to read: your message showing later must not pull you back
            this.changeMode("reading", source);
        }
        this.trace().record("input", { src: source, dir: dir, mode: this.mode() });
        return this;
    }

    /**
     * @description The user is scrolling: their gesture is live, and the scrollbar shows until scrollbarLingerMs() after the last input.
     * @returns {SvChatScroller}
     * @category Input
     */
    markUserScrolling () {
        this.setUserScrollUntil(performance.now() + this.gestureLiveMs());
        if (!this.element().classList.contains("sv-user-scrolling")) {
            this.element().classList.add("sv-user-scrolling");
            this.trace().record("scrollbar", { on: true });
        }
        this.addTimeout(() => this.hideScrollbar(), this.scrollbarLingerMs(), "scrollbarLinger"); // replaces the pending one
        return this;
    }

    /**
     * @description The scrollbar hides again (a no-op once detached).
     * @returns {SvChatScroller}
     * @category Input
     */
    hideScrollbar () {
        if (!this.isAttached()) {
            return this; // detached (the view retired) before the linger ran out
        }
        this.element().classList.remove("sv-user-scrolling");
        this.trace().record("scrollbar", { on: false });
        return this;
    }

    // --- scroll events ---

    /**
     * @description Classifies a scroll event: ours (where our last write left
     * it), the user's (while their gesture is live), or the browser's.
     * Only a user scroll down to the bottom re-engages following.
     * @returns {SvChatScroller}
     * @category Input
     */
    onScrollEvent () {
        const g = this.measure();
        const from = this.lastScrollTop();
        this.setLastScrollTop(g.top);
        if (this.lastWritten() !== null && Math.abs(g.top - this.lastWritten()) < 1) {
            return this;
        }
        const isUser = this.isUserScrolling() || this.isPointerDownInList(); // the pointer down: a scrollbar drag (an overlay bar has no width to hit-test), a selection
        this.trace().record("scroll", { cls: isUser ? "user" : "browser", from: Math.round(from), to: Math.round(g.top), mode: this.mode() });
        this.rememberHold(g); // the last read: writes (the scrollbar's class) follow
        if (isUser) {
            this.markUserScrolling();
            this.modeFromUserScroll(g, from);
            this.setRest({ top: g.top, height: g.height });
        }
        return this.updateContinueLink(g);
    }

    /**
     * @description A user scroll down to the bottom follows again; one up is reading.
     * @param {Object} g - measure()
     * @param {Number} from
     * @returns {SvChatScroller}
     * @category Modes
     */
    modeFromUserScroll (g, from) {
        if (g.top > from && this.isAtBottom(g)) {
            this.releaseTapHold("scrolledToBottom");
            this.changeMode("following", "scrolledToBottom");
        } else if (g.top < from) {
            this.changeMode("reading", "scrolledUp");
        }
        return this;
    }

    // --- the continue link ---

    /**
     * @description "Continue to the latest" shows whenever shown content
     * extends below the view, in any mode: reading, a tap's hold, narration
     * off with your message pinned. Never at the bottom, and not while the
     * view is gliding there anyway (following growth, or a spring to the
     * bottom), so an ordinary follow does not flash it.
     * @param {Object} g - measure(), with top as it now is
     * @returns {SvChatScroller}
     * @category Link
     */
    /**
     * @description Whether the view is on its way to the bottom by itself:
     * following growth (the next pass glides), or a spring to the bottom.
     * @returns {Boolean}
     * @category Link
     */
    isGlidingToBottom () {
        return this.isFollowingGrowth() || !!(this.spring() && this.spring().kind === "bottom");
    }

    updateContinueLink (g) {
        const shows = !this.isAtBottom(g) && !this.isGlidingToBottom();
        if (this.host().setContinueLinkShown(shows)) {
            this.trace().record("link", { show: shows });
        }
        return this;
    }

}.initThisClass());
