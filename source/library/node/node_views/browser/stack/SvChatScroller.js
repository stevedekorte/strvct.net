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
 * A send puts the sent message at the top: a spacer after the list, sized
 * from layout on every resize, makes the room, and shrinks to 0 as the reply
 * fills the screen. Content that changes size above the first visible tile
 * is compensated in the same resize callback (before paint), so nothing seen
 * moves.
 *
 * The host (SvScrollView) supplies element(), tileElements(),
 * followsGrowth() and setContinueLinkShown(aBool).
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
     * @description Whether this is a real browser: not Node, and a document
     * and window exist. A headless host has neither (or only shims).
     * @returns {Boolean}
     * @category Environment
     */
    static isInRealBrowser () {
        return SvPlatform.isBrowserPlatform() && typeof document !== "undefined" && typeof globalThis.innerWidth === "number";
    }

    static canRunHere () {
        return this.allowsHeadless() || this.isInRealBrowser();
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
            const slot = this.newSlot("spring", null); // { kind: "anchor"|"bottom", why, position, velocity, time }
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

    atBottomPx () {
        return 4;
    }

    snapScreens () {
        return 2; // a spring farther than this many screens snaps instead
    }

    scrollbarLingerMs () {
        return 800;
    }

    gestureLiveMs () {
        return 300; // scroll events this long after a user input (or a user scroll) are the user's
    }

    springConstants () {
        return { damping: 0.7, stiffness: 0.05, mass: 1.25 }; // use-stick-to-bottom's
    }

    // --- attaching ---

    element () {
        return this.host().element();
    }

    trace () {
        return SvScrollTrace.shared();
    }

    /**
     * @description Starts observing the list and its input. Raw passive
     * listeners: a framework-internal exception to the event-listener
     * classes, as the scroll view's input timestamps were.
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
        ["scroll", "wheel", "touchstart", "touchmove", "keydown", "pointerdown"].forEach(name => this.listen(e, name));
        this.listen(e.ownerDocument, "selectionchange");
        this.startObservers();
        SvChatScroller.addStyleSheetOnce();
        return this;
    }

    listen (target, name) {
        const fn = (event) => this[this.handlerNames()[name]](event);
        target.addEventListener(name, fn, { passive: true });
        this.listeners().push([target, name, fn]);
        return this;
    }

    handlerNames () {
        return { scroll: "onScrollEvent", wheel: "onWheelEvent", touchstart: "onTouchStartEvent", touchmove: "onTouchMoveEvent",
            keydown: "onKeyDownEvent", pointerdown: "onPointerDownEvent", selectionchange: "onSelectionChangeEvent" };
    }

    newSpacer () {
        const spacer = this.element().ownerDocument.createElement("div");
        spacer.className = "SvChatScrollSpacer";
        spacer.style.height = "0px";
        this.element().insertBefore(spacer, this.element().children[1] || null); // after the list, before the continue link
        return spacer;
    }

    startObservers () {
        if (typeof ResizeObserver === "undefined") {
            return this;
        }
        const resize = new ResizeObserver(() => this.onLayoutChanged("resize"));
        const content = this.element().firstElementChild;
        const mutation = new MutationObserver(() => this.observeTiles());
        resize.observe(this.element());
        resize.observe(content);
        mutation.observe(content, { childList: true });
        this.setObservers([resize, mutation]);
        return this.observeTiles();
    }

    observeTiles () {
        const resize = this.observers()[0];
        this.host().tileElements().forEach(tile => resize.observe(tile)); // re-observing is a no-op
        return this;
    }

    isAttached () {
        return this.listeners() !== null;
    }

    detach () {
        (this.observers() || []).forEach(o => o.disconnect());
        (this.listeners() || []).forEach(([target, name, fn]) => target.removeEventListener(name, fn, { passive: true }));
        this.stopSpring("detach");
        this.setObservers(null);
        this.setListeners(null);
        return this;
    }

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
        this.setAnchorElement(tileElement);
        this.setAnchorTop(null);
        this.changeMode("following", "send");
        this.trace().record("send", {});
        this.onLayoutChanged("send"); // sizes the spacer first
        return this.springTo("anchor", "send");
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

    isFollowingGrowth () {
        return this.mode() === "following" && this.host().followsGrowth();
    }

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
     * tile that is replaced (a guest's local copy of the message, swapped for
     * the host's saved one) or hidden does not lose it: the spacer must keep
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

    bottomOf (g) {
        return Math.max(0, g.height - g.client);
    }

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
        const g = this.measure();
        if (g.client === 0) {
            return this; // hidden (another tab, a closed pane): nothing is shown, so nothing to keep in place
        }
        const shift = this.holdShift(g);
        const clamp = this.clampUndone(g);
        const spacer = this.wantedSpacer(g);
        const height = g.height + spacer - this.spacerHeight();
        this.trace().record("layout", { why: reason, h: g.height, c: g.client, top: Math.round(g.top), shift: shift || undefined, clamp: clamp || undefined });
        const bottom = Math.max(0, height - g.client);
        const top = this.isLanding() ? bottom : Math.min(g.top + shift + clamp, bottom);
        const hold = this.tileAt(g, top); // the last read: writes follow
        this.setSpacerTo(spacer);
        if (this.spring()) {
            this.spring().position += shift + clamp;
        }
        if (shift && !this.anchorElement() && this.anchorTop() !== null) {
            this.setAnchorTop(this.anchorTop() + shift); // content changed above: no live tile measures it now
        }
        const applied = Math.abs(top - g.top) >= 1 ? this.write(top, this.isLanding() ? "land" : "compensate:" + (clamp ? "clamp" : reason)) : g.top;
        this.setHold(hold);
        this.setRest({ top: applied, height: height });
        return this.settle(Object.assign(g, { top: applied, height: height }));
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

    isLanding () {
        return performance.now() < this.landingUntil();
    }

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
        if (this.isFollowingGrowth() && !this.spring() && this.bottomOf(g) - g.top >= 2) { // not a sub-pixel rounding of the anchor
            this.springTo("bottom", "follow", g);
        }
        return this.updateContinueLink(g);
    }

    rememberHold (g) {
        this.setHold(this.tileAt(g, g.top)); // g.top: the scroll position now (a write's read-back left layout clean)
        return this;
    }

    // --- the spacer ---

    /**
     * @description The spacer is exactly the room your sent message needs to
     * sit at the top: the viewport height less everything from the message
     * to the end of the content. Measured each pass, so it cannot drift.
     * @param {Object} g - measure()
     * @returns {Number} its height
     * @category Spacer
     */
    wantedSpacer (g) {
        if (g.anchorTop === null) {
            return this.spacerHeight();
        }
        return Math.max(0, Math.ceil(g.client - (g.height - this.spacerHeight() - g.anchorTop)));
    }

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
     * @description THE write: sets scrollTop and reads back what the browser
     * applied, so the scroll event it causes is recognised as ours.
     * @param {Number} top
     * @param {String} reason
     * @returns {Number} the applied scrollTop
     * @category Writing
     */
    write (top, reason) {
        const e = this.element();
        const from = this.lastScrollTop();
        e.scrollTop = top;
        const applied = e.scrollTop;
        this.setLastWritten(applied);
        this.setLastScrollTop(applied);
        this.setRest({ top: applied, height: e.scrollHeight });
        this.trace().record("write", { from: Math.round(from), to: Math.round(applied), target: Math.round(top), why: reason, caller: this.trace().callerSummary(1) });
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
            return this.rememberHold(Object.assign(g, { top: this.write(target, reason + ":snap") }));
        }
        const old = this.spring();
        this.setLastWritten(old ? this.lastWritten() : g.top); // the spring's baseline: a frame that finds the view elsewhere stops
        this.setSpring({ kind: kind, why: reason, position: g.top, velocity: old ? old.velocity : 0, time: performance.now() });
        this.trace().record("spring", { phase: "start", kind: kind, why: reason, from: Math.round(g.top), target: Math.round(target) });
        return old ? this : this.requestFrame();
    }

    springTarget (kind, g) {
        if (kind === "anchor") {
            return g.anchorTop === null ? null : Math.min(g.anchorTop, this.bottomOf(g));
        }
        return this.bottomOf(g);
    }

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
        if (this.lastWritten() !== null && Math.abs(g.top - this.lastWritten()) >= 1) {
            if (!this.springSurvivesLayoutMove(spring)) {
                return this.stopSpring("moved"); // something else moved the view: never fight it
            }
            this.trace().record("spring", { phase: "rebase", kind: spring.kind, from: Math.round(spring.position), to: Math.round(g.top) });
            spring.position = g.top; // layout moved it (a clamp, a replaced tile): carry on from here
        }
        const target = this.springTarget(spring.kind, g);
        const arrived = target === null || this.stepSpring(spring, target, now);
        g.top = this.write(arrived ? (target === null ? g.top : target) : spring.position, (arrived ? "arrive:" : "spring:") + spring.why);
        if (arrived) {
            this.stopSpring("arrived");
        } else {
            this.requestFrame();
        }
        return this.rememberHold(g).settle(g);
    }

    /**
     * @description Whether a spring carries on when layout, not the user,
     * moved the view under it (the user's input stops a spring in its own
     * handler). A send's spring does when nothing else would finish the
     * send: while following growth, the follow spring settle() starts takes
     * over (the spacer makes the bottom your message's top); with narration
     * off nothing does, and a guest's message swapped for the host's saved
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
        let ticks = Math.min(6, Math.max(0, (now - spring.time) / (1000 / 60)));
        spring.time = now;
        while (ticks > 0) {
            const dt = Math.min(1, ticks);
            spring.velocity = (k.damping * spring.velocity + k.stiffness * (target - spring.position)) / k.mass;
            spring.position += spring.velocity * dt;
            ticks -= dt;
        }
        return Math.abs(target - spring.position) < 0.5 && Math.abs(spring.velocity) < 0.5;
    }

    stopSpring (why) {
        if (this.spring()) {
            this.trace().record("spring", { phase: "stop", kind: this.spring().kind, why: why });
            this.setSpring(null);
        }
        return this;
    }

    // --- input: the user's intent ---

    onWheelEvent (event) {
        return this.userInput("wheel", event.deltaY < 0 ? "up" : "down");
    }

    onTouchStartEvent (event) {
        this.setTouchY(event.touches[0] ? event.touches[0].clientY : null);
        return this;
    }

    onTouchMoveEvent (event) {
        const y = event.touches[0] ? event.touches[0].clientY : null;
        const last = this.touchY();
        this.setTouchY(y);
        if (y === null || last === null || Math.abs(y - last) < 1) {
            return this;
        }
        return this.userInput("touch", y > last ? "up" : "down"); // a finger moving down scrolls up
    }

    onKeyDownEvent (event) {
        const dir = { PageUp: "up", ArrowUp: "up", Home: "up", PageDown: "down", ArrowDown: "down", End: "down", " ": "down" }[event.key];
        return dir ? this.userInput("key", dir) : this;
    }

    onPointerDownEvent (event) {
        const onScrollbar = event.target === this.element() && event.offsetX >= this.element().clientWidth;
        return onScrollbar ? this.userInput("scrollbar", "up") : this;
    }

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
            this.changeMode("reading", source);
        }
        this.trace().record("input", { src: source, dir: dir, mode: this.mode() });
        return this;
    }

    markUserScrolling () {
        this.setUserScrollUntil(performance.now() + this.gestureLiveMs());
        if (!this.element().classList.contains("sv-user-scrolling")) {
            this.element().classList.add("sv-user-scrolling");
            this.trace().record("scrollbar", { on: true });
        }
        this.addTimeout(() => this.hideScrollbar(), this.scrollbarLingerMs(), "scrollbarLinger"); // replaces the pending one
        return this;
    }

    hideScrollbar () {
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
        const isUser = this.isUserScrolling();
        this.trace().record("scroll", { cls: isUser ? "user" : "browser", from: Math.round(from), to: Math.round(g.top), mode: this.mode() });
        if (isUser) {
            this.markUserScrolling();
            this.modeFromUserScroll(g, from);
            this.setRest({ top: g.top, height: g.height });
        }
        this.rememberHold(g);
        return this.updateContinueLink(g);
    }

    modeFromUserScroll (g, from) {
        if (g.top > from && this.isAtBottom(g)) {
            this.changeMode("following", "scrolledToBottom");
        } else if (g.top < from) {
            this.changeMode("reading", "scrolledUp");
        }
        return this;
    }

    // --- the continue link ---

    /**
     * @description "Continue to the latest" shows when the view is not
     * following growth and there is content below; never at the bottom.
     * @param {Object} g - measure(), with top as it now is
     * @returns {SvChatScroller}
     * @category Link
     */
    updateContinueLink (g) {
        const following = this.isFollowingGrowth() || (this.spring() && this.spring().kind === "bottom");
        const shows = !following && !this.isAtBottom(g);
        if (this.host().setContinueLinkShown(shows)) {
            this.trace().record("link", { show: shows });
        }
        return this;
    }

}.initThisClass());
