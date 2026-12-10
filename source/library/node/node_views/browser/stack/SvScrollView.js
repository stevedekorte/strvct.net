/**
 * @module library.node.node_views.browser.stack
 */

"use strict";

/**
 * @class SvScrollView
 * @extends SvDomView
 * @classdesc
 * SvScrollView is a specialized view that provides scrolling with a
 * stick-to-bottom behavior for chat-like content.
 *
 * Design: scroll behavior is driven by INTENT, not by measured position.
 *
 * scrollIntent is one of:
 * - "bottom":   keep the viewport pinned to the bottom of the content
 * - "preserve": keep the tile the user is reading at a fixed viewport offset
 *
 * Intent changes ONLY on:
 * - user-initiated scrolling (wheel / touch / mouse / key input followed by
 *   scroll events): always selects "preserve", even at the bottom — a
 *   reader who scrolls to the end of a streaming reply is not asking to
 *   follow it
 * - explicit API calls: pinToBottom(), scrollToBottomSmooth() (which drops
 *   back to "preserve" once it arrives), anchorOnSubview() (question
 *   anchoring), resetForNewContent()
 *
 * So after the one scroll that anchors a sent message, content arriving
 * below never moves the viewport. "bottom" is for landing on a freshly
 * opened conversation and for explicit requests.
 *
 * Geometry changes (streaming text growth, images acquiring their intrinsic
 * size, tiles added or removed, viewport resizes) NEVER change intent — they
 * only cause the current intent to be re-applied. This is what makes the
 * scroll position immune to the async races of the previous
 * measure-then-latch design (stale wasAtBottom): a layout change can no
 * longer be mistaken for a user decision.
 *
 * Geometry changes are observed two ways:
 * - a MutationObserver (owned by SvScrollContentView) for childList changes
 * - a ResizeObserver on the scroller and content elements, which catches
 *   what the MutationObserver structurally cannot: text growing inside an
 *   existing DOM node (streaming), images acquiring their intrinsic size
 *   after decode, and viewport height changes
 *
 * Scroll events are classified into three kinds:
 * - programmatic: caused by our own scrollTop writes (matched against the
 *   pendingProgrammaticScrolls list) — never reinterpreted as user intent
 * - user: within a "user scroll session" armed by an input event and
 *   sustained by scroll-event continuity (which covers touch momentum after
 *   the finger lifts) — the ONLY kind that updates intent and the viewport
 *   reference
 * - foreign: everything else (e.g. the browser natively scrolling a focused
 *   element into view) — ignored; the current intent re-asserts on the next
 *   geometry change
 *
 * Anchor mode (question anchoring): anchorOnSubview() brings a message tile to
 * the top of the viewport while its response streams in below. The bottom
 * padding (the "runway") is only as much as it takes to hold it there, and
 * shrinks as the response fills it; after the anchor is released only blank
 * that is still on screen survives, and it goes once it scrolls out of view.
 * The padding also absorbs content shrinking under a view at the end, so the
 * browser never clamps scrollTop (chat scroll, proposal G, 2026-12-10).
 *
 * Following vs reading: the view follows what is revealed (SvScrollView_follow)
 * only while isFollowing. Any user scroll makes the reader a reader; reaching
 * the end again, a send, the continue link, or resumeFollowing() makes them a
 * follower again. "Continue to the latest" shows only once the reader has
 * scrolled UP since they were last following, and never at the bottom ("at
 * the bottom" = within computeScrollTolerance() px of the natural end, the
 * padding not counted).
 *
 * Narration decides the motion (followsNarration): with narration off on this
 * device nothing follows at all; a send snaps its message to the top, and
 * everything after it appears in place, with a line in the strip for what
 * lands off screen.
 *
 * One scroll owner: while a glide (glideTo) is in flight, geometry passes only
 * adjust the padding; nothing else writes scrollTop. No programmatic move goes
 * past the natural end.
 */
(class SvScrollView extends SvDomView {

    /**
     * @description Initializes the prototype slots for the SvScrollView
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {Boolean} sticksToBottom - Whether the stick-to-bottom
         * machinery (intent tracking, observers, button) is active
         * @category Configuration
         */
        {
            const slot = this.newSlot("sticksToBottom", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {String} scrollIntent - "bottom" (pin viewport to content
         * bottom) or "preserve" (hold the reading position). Changed only by
         * user-classified scrolling and explicit API calls — never by
         * geometry measurements.
         * @category State
         */
        {
            const slot = this.newSlot("scrollIntent", "bottom");
            slot.setSlotType("String");
        }

        /**
         * @member {Boolean} isAnchored - True while question-anchor mode is
         * active: "preserve" intent plus bottom padding that makes room to
         * hold the anchored tile at the viewport top.
         * @category State
         */
        {
            const slot = this.newSlot("isAnchored", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {SvNode} viewportRefNode - The node of the tile at the top
         * of the viewport, used by "preserve" intent to restore the reading
         * position after layout changes elsewhere (images completing above,
         * tile re-syncs, browser scrollTop clamps). Tracked by NODE (not
         * tile) so a re-created tile still resolves.
         * @category State
         */
        {
            const slot = this.newSlot("viewportRefNode", null);
            slot.setSlotType("SvNode");
        }

        /**
         * @member {Number} viewportRefOffset - The reference tile's offset
         * from the viewport top (tile offsetTop - scrollTop) at the last
         * user scroll.
         * @category State
         */
        {
            const slot = this.newSlot("viewportRefOffset", 0);
            slot.setSlotType("Number");
        }

        /**
         * @member {SvScrollToBottomButton} scrollToBottomButton - Floating button shown when not at bottom
         * @category UI
         */
        {
            const slot = this.newSlot("scrollToBottomButton", null);
            slot.setSlotType("SvScrollToBottomButton");
        }

        /**
         * @member {ResizeObserver} contentResizeObserver - Observes the
         * scroller and content elements so pure height changes (streaming
         * text growth, image decode, viewport resize) re-apply the current
         * intent. The MutationObserver alone cannot see these.
         * @category DOM
         */
        {
            // a coalesced content-mutation pass is waiting for the next frame
            const slot = this.newSlot("isMutationPassScheduled", false);
            slot.setSlotType("Boolean");
        }

        {
            const slot = this.newSlot("contentResizeObserver", null);
            slot.setSlotType("ResizeObserver");
        }

        /**
         * @member {Function} userInputListener - Shared handler recording
         * user input (wheel / touch / mouse / key) that arms a user scroll
         * session. Kept for removal on retire.
         * @category DOM
         */
        {
            const slot = this.newSlot("userInputListener", null);
            slot.setSlotType("Function");
        }

        /**
         * @member {Number} userScrollSessionUntil - Timestamp (performance.now
         * ms) until which scroll events are classified as user-initiated.
         * Armed by input events, extended by scroll-event continuity so touch
         * momentum stays classified as the user's scroll.
         * @category State
         */
        {
            const slot = this.newSlot("userScrollSessionUntil", 0);
            slot.setSlotType("Number");
        }

        /**
         * @member {Array} pendingProgrammaticScrolls - Records of our own
         * scrollTop writes ({top, at}) awaiting their scroll events, so those
         * events are never reinterpreted as user intent.
         * @category State
         */
        {
            const slot = this.newSlot("pendingProgrammaticScrolls", null);
            slot.setSlotType("Array");
        }

        /**
         * @member {Boolean} hasPendingIntentRetry - True while a deferred
         * applyScrollIntent() is scheduled (used when an apply is suppressed
         * during an active user scroll session).
         * @category State
         */
        {
            const slot = this.newSlot("hasPendingIntentRetry", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Number} jumpLogLastScrollTop - Last scrollTop seen by the
         * always-on scroll-jump diagnostic.
         * @category Diagnostics
         */
        {
            const slot = this.newSlot("jumpLogLastScrollTop", null);
            slot.setSlotType("Number");
        }

        /**
         * @member {Function} scrollDebugFocusListener - Opt-in diagnostic
         * focusin listener (localStorage.SvScrollDebug = "1").
         * @category Diagnostics
         */
        {
            const slot = this.newSlot("scrollDebugFocusListener", null);
            slot.setSlotType("Function");
        }

        /**
         * @member {Boolean} lastContinueLinkDecision - The last show/hide
         * decision for the continue-reading link, so the opt-in diagnostic
         * logs transitions rather than every scroll event.
         * @category Diagnostics
         */
        {
            const slot = this.newSlot("lastContinueLinkDecision", null);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Boolean} isFollowing - Whether the reader is following what is
         * revealed (live) rather than reading elsewhere. Only following moves
         * the view to keep up with new content.
         * @category State
         */
        {
            const slot = this.newSlot("isFollowing", true);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Boolean} hasScrolledUpSinceFollowing - Whether the reader has
         * scrolled up since they were last following: the only state in which
         * "Continue to the latest" shows.
         * @category State
         */
        {
            const slot = this.newSlot("hasScrolledUpSinceFollowing", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Number} lastKnownScrollTop - scrollTop at the last scroll event,
         * to tell an upward user scroll from a downward one.
         * @category State
         */
        {
            const slot = this.newSlot("lastKnownScrollTop", 0);
            slot.setSlotType("Number");
        }

        /**
         * @member {Object} glide - The programmatic scroll in flight ({from, to,
         * start, duration}), or null. While it runs it owns scrollTop.
         * @category Scrolling
         */
        {
            const slot = this.newSlot("glide", null);
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {SvNode} anchorNode - The node anchored at the top (the message
         * just sent) while its response comes in; the runway is sized from it.
         * @category State
         */
        {
            const slot = this.newSlot("anchorNode", null);
            slot.setSlotType("SvNode");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {Boolean} allowsScrollbar - Whether this view shows a
         * scrollbar at all (its node's nodeShowsScrollbar hint, via SvNavView):
         * then only while the reader scrolls (revealScrollbar).
         * @category UI
         */
        {
            const slot = this.newSlot("allowsScrollbar", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Set} noticedNodes - Nodes whose tiles have already been seen
         * to appear, so each appearance is acted on once.
         * @category State
         */
        {
            const slot = this.newSlot("noticedNodes", null);
            slot.setSlotType("Set");
        }

        /**
         * @member {Array} unseenNodes - Nodes that appeared off screen and want
         * the reader to know (nodeUnseenLabel), in order of appearance.
         * @category State
         */
        {
            const slot = this.newSlot("unseenNodes", null);
            slot.setSlotType("Array");
        }

        /**
         * @member {Set} shownPlacedKeys - Keys of the elements placed inside
         * tiles (pictures in a reply) that have been shown, so each is
         * announced once however often its tile is rebuilt.
         * @category State
         */
        {
            const slot = this.newSlot("shownPlacedKeys", null);
            slot.setSlotType("Set");
        }

        /**
         * @member {Number} landedAt - While the view lands on new content: when
         * the last tile appeared (null until one has). Tiles appearing within
         * landingSettleMs() of it are the conversation loading, not arrivals.
         * @category State
         */
        {
            const slot = this.newSlot("landedAt", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {SvNode} pendingAnchorNode - A sent message that was not shown
         * yet when it asked to be anchored (it waits behind a reply still being
         * narrated): anchored when its tile appears (SvScrollView_attention).
         * @category State
         */
        {
            const slot = this.newSlot("pendingAnchorNode", null);
            slot.setSlotType("SvNode");
            slot.setAllowsNullValue(true);
        }
    }

    /**
     * @description Initializes the SvScrollView
     * @returns {SvScrollView} The initialized SvScrollView instance
     * @category Initialization
     */
    init () {
        super.init();
        this.setDisplay("block");
        this.setPosition("relative");
        this.setTopPx(null);
        this.setMsOverflowStyle("none");
        this.setOverflow("-moz-scrollbars-none");
        this.setBackgroundColor("transparent");
        this.setIsRegisteredForBrowserDrop(true);
        this.setPendingProgrammaticScrolls([]);
        this.setNoticedNodes(new Set());
        this.setShownPlacedKeys(new Set());
        this.setUnseenNodes([]);
        return this;
    }

    /**
     * @description Releases observers and listeners.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Lifecycle
     */
    prepareToRetire () {
        // Release ours BEFORE super: super's retire detaches the element, and
        // removing listeners from it afterwards threw (first seen when closed
        // anchored-tab panes began to retire, 2026-10-07).
        const observer = this.contentResizeObserver();
        if (observer) {
            observer.disconnect();
            this.setContentResizeObserver(null);
        }
        const listener = this.userInputListener();
        if (listener && this.element()) {
            this.userInputEventNames().forEach((name) => {
                this.element().removeEventListener(name, listener, { capture: true });
            });
        }
        this.setUserInputListener(null);
        super.prepareToRetire();
        return this;
    }

    // --- drop delegation to content view ---

    /**
     * @description Delegates drop acceptance to the scroll content view.
     * This ensures drops anywhere in the scroll area (including empty
     * space below the content) are handled by the content view.
     * @param {Event} event - The drag/drop event.
     * @returns {boolean} Whether the content view accepts the drop.
     * @category Drop Handling
     */
    acceptsDrop (event) {
        const cv = this.scrollContentView();
        const result = cv && cv.acceptsDrop ? cv.acceptsDrop(event) : false;
        //console.log("SvScrollView: acceptsDrop: event:", event.type, "result:", result);
        return result;
    }

    /**
     * @description Delegates the drop event to the scroll content view.
     * @param {Event} event - The drop event.
     * @returns {boolean} Whether the drop was handled.
     * @category Drop Handling
     */
    onBrowserDrop (event) {
        const cv = this.scrollContentView();
        if (cv) {
            return cv.onBrowserDrop(event);
        }
        event.preventDefault();
        return false;
    }

    // --- view hierarchy ---

    /**
     * @description Returns the first subview as the scroll content view
     * @returns {SvDomView} The scroll content view
     * @category View Hierarchy
     */
    scrollContentView () {
        return this.subviews().first();
    }

    /**
     * @description Returns the first subview as the content view
     * @returns {SvDomView} The content view
     * @category View Hierarchy
     */
    contentView () {
        return this.subviews().first();
    }

    // --- setup ---

    /**
     * @description Starts listening for scroll events
     * @category Event Handling
     */
    listenForScroll () {
        this.scrollListener().setIsListening(true);
    }

    /**
     * @description Sets whether the view should stick to the bottom,
     * starting the observers and listeners the feature needs.
     * @param {Boolean} aBool - Whether to stick to the bottom
     * @returns {SvScrollView} The SvScrollView instance
     * @category Configuration
     */
    setSticksToBottom (aBool) {
        if (this._sticksToBottom !== aBool) {
            this._sticksToBottom = aBool;
            if (aBool) {
                // the view does its own anchoring: the browser's would be a second writer
                this.setCssProperty("overflow-anchor", "none");
                this.listenForScroll();
                this.startUserInputMonitoringIfNeeded();
                this.startResizeObserverIfNeeded();
                this.contentView().startContentMutationObserverIfNeeded();
                this.setupScrollToBottomButton();
                this.startScrollDebugFocusListenerIfNeeded();
            }
        }
        return this;
    }

    /**
     * @description Event names whose occurrence identifies subsequent scroll
     * events as user-initiated.
     * @returns {Array} The event names.
     * @category Event Handling
     */
    userInputEventNames () {
        return ["wheel", "touchstart", "touchmove", "mousedown", "keydown"];
    }

    /**
     * @description Installs passive capture listeners that timestamp user
     * input, arming the user-scroll-session classifier. NOTE: these are
     * deliberately raw listeners (a framework-internal exception to the
     * event-listener-class convention) — they must only record a timestamp,
     * with no delegate dispatch or gesture side effects.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Event Handling
     */
    startUserInputMonitoringIfNeeded () {
        if (!this.userInputListener()) {
            const listener = (event) => this.recordUserInput(event);
            this.setUserInputListener(listener);
            this.userInputEventNames().forEach((name) => {
                this.element().addEventListener(name, listener, { passive: true, capture: true });
            });
        }
        return this;
    }

    /**
     * @description Starts the ResizeObserver on the scroller and content
     * elements. This is what catches geometry changes the MutationObserver
     * cannot: streaming text growing inside an existing DOM node, images
     * acquiring their intrinsic size after decode, and viewport resizes.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category DOM
     */
    startResizeObserverIfNeeded () {
        if (this.contentResizeObserver() || (typeof ResizeObserver === "undefined")) {
            return this;
        }
        const observer = new ResizeObserver(() => this.onContentGeometryChanged());
        this.setContentResizeObserver(observer);
        this.observeElementResize(this.element(), "border-box");
        const contentView = this.contentView();
        if (contentView) {
            // The content's CONTENT box: the runway is its bottom padding, which
            // this observer's own pass writes. Watching the border box made each
            // of those writes re-trigger the observer ("ResizeObserver loop
            // completed with undelivered notifications").
            this.observeElementResize(contentView.element(), "content-box");
        }
        return this;
    }

    /**
     * @description Observes an element's border-box size (falling back to
     * the default box on browsers without options support).
     * @param {Element} element - The element to observe.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category DOM
     */
    observeElementResize (element, box) {
        const observer = this.contentResizeObserver();
        try {
            observer.observe(element, { box: box || "border-box" });
        } catch {
            observer.observe(element); // older Safari: no observe options support
        }
        return this;
    }

    /**
     * @description Creates and adds the scroll-to-bottom button if not already present.
     * The button is added directly to the SvScrollView's DOM element (not as a framework subview)
     * so it doesn't interfere with the subview hierarchy. Uses position:sticky to stay
     * fixed at the bottom of the scroll viewport.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category UI
     */
    setupScrollToBottomButton () {
        if (!this.scrollToBottomButton()) {
            const button = SvScrollToBottomButton.clone();
            button.setScrollView(this);
            this.setScrollToBottomButton(button);
            // Append to DOM directly rather than using addSubview,
            // to avoid interfering with contentView()/scrollContentView()
            this.element().appendChild(button.element());
        }
        return this;
    }

    /**
     * @description Installs the opt-in focusin diagnostic
     * (localStorage.SvScrollDebug = "1") — programmatic focus() scrolls the
     * focused element into view natively, without any scroll API call our
     * other logging could catch.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Diagnostics
     */
    startScrollDebugFocusListenerIfNeeded () {
        if (!this.scrollDebugFocusListener() && this.isScrollDebugging()) {
            const listener = (event) => {
                const t = event.target;
                console.log("[ScrollDebug] focusin inside scroll view: <" + t.tagName.toLowerCase() + "> class='" +
                    String(t.className).slice(0, 80) + "'\n" + new Error().stack.split("\n").slice(2, 7).join("\n"));
            };
            this.setScrollDebugFocusListener(listener);
            this.element().addEventListener("focusin", listener);
        }
        return this;
    }

    /**
     * @description Whether verbose scroll diagnostics are enabled
     * (localStorage.SvScrollDebug = "1").
     * @returns {Boolean} Whether scroll debugging is on.
     * @category Diagnostics
     */
    isScrollDebugging () {
        if ((typeof localStorage !== "undefined") && (localStorage.getItem("SvScrollDebug") === "1")) {
            return true;
        }
        // URL-typeable variant ("scrolldebug=1" anywhere in the url, hash
        // included) for environments where a console paste isn't possible —
        // same rationale and whole-href check as SvThrashDetector.
        return (typeof window !== "undefined") && window.location
            && String(window.location.href || "").includes("scrolldebug=1");
    }

    // --- scroll event classification ---

    /**
     * @description Records user input, arming (or extending) the user scroll
     * session and ending any in-flight glide where it is.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Event Handling
     */
    recordUserInput (event) {
        const now = performance.now();
        this.traceGesture(event, now);
        this.setUserScrollSessionUntil(Math.max(this.userScrollSessionUntil(), now + this.userInputArmMs()));
        this.endGlideHere();
        return this;
    }

    /**
     * @description The scrollbar's thumb color while it shows.
     * @returns {String}
     * @category UI
     */
    scrollbarShownColor () {
        return "var(--sv-text-dim) transparent";
    }

    /**
     * @description How long the scrollbar stays after the reader's last scroll.
     * @returns {Number} ms
     * @category UI
     */
    scrollbarLingerMs () {
        return 900;
    }

    /**
     * @description Whether the view allows a scrollbar: its width is kept (so a
     * classic scrollbar keeps its room and the text never rewraps), its thumb
     * transparent until the reader scrolls. Chrome on macOS shows an overlay
     * scrollbar on every scroll, the view's own glides included (2026-12-11,
     * Dean: "the scroll bar appears when new text is added").
     * @param {Boolean} oldValue
     * @param {Boolean} newValue
     * @category UI
     */
    didUpdateSlotAllowsScrollbar (oldValue, newValue) {
        this.setCssProperty("scrollbar-color", newValue ? "transparent transparent" : null);
    }

    /**
     * @description The reader scrolled: the scrollbar shows, and fades
     * scrollbarLingerMs() after their last scroll. Style writes only.
     * @returns {SvScrollView}
     * @category UI
     */
    revealScrollbar () {
        if (!this.allowsScrollbar()) {
            return this;
        }
        this.setCssProperty("scrollbar-color", this.scrollbarShownColor());
        this.addTimeout(() => this.hideScrollbar(), this.scrollbarLingerMs(), "hideScrollbar");
        return this;
    }

    /**
     * @description The scrollbar's thumb goes transparent again.
     * @returns {SvScrollView}
     * @category UI
     */
    hideScrollbar () {
        if (this.allowsScrollbar()) {
            this.setCssProperty("scrollbar-color", "transparent transparent");
        }
        return this;
    }

    /**
     * @description Records a gesture in the scroll trace: the first of a run
     * (a wheel fires many events; one is enough until it pauses).
     * @param {Event} event
     * @param {Number} now
     * @returns {SvScrollView}
     * @category Diagnostics
     */
    traceGesture (event, now) {
        const trace = SvScrollTrace.shared();
        if (trace.isEnabled() && event && (now > this.userScrollSessionUntil() || event.type !== "wheel")) {
            const target = event.target && event.target.closest ? event.target.closest("[class]") : null;
            trace.record("gesture", { type: event.type, on: target ? String(target.className).split(" ")[0].slice(0, 40) : null, gliding: this.isGliding() });
        }
        return this;
    }

    /**
     * @description The reader's gesture (a tap on a card, a wheel, a touch)
     * ends a glide in flight, and where the view stopped becomes the reading
     * position. Ending it without that left the reading position where it
     * was before the glide began (the last send, or where the view landed),
     * and the next layout pass restored the view to it: a tap on Roll during
     * the card's arrival glide moved the view back up (2026-12-10, Dean).
     * One read (scrollTop), in an input handler, before any write.
     * @returns {SvScrollView}
     * @category Scrolling
     */
    endGlideHere () {
        if (this.isGliding()) {
            this.setGlide(null);
            this.deriveViewportRef();
            SvScrollTrace.shared().record("glideStop", { by: "gesture", top: this.isTracing() ? Math.round(this.element().scrollTop) : null });
        }
        return this;
    }

    /**
     * @description How long after an input event scroll events count as
     * user-initiated.
     * @returns {Number} Milliseconds.
     * @category Configuration
     */
    userInputArmMs () {
        return 250;
    }

    /**
     * @description How long scroll-event continuity keeps a user scroll
     * session alive (covers touch momentum between frames).
     * @returns {Number} Milliseconds.
     * @category Configuration
     */
    scrollSessionExtendMs () {
        return 200;
    }

    /**
     * @description How long an unmatched programmatic-scroll record is kept
     * before being discarded (its event was coalesced away).
     * @returns {Number} Milliseconds.
     * @category Configuration
     */
    pendingScrollTtlMs () {
        return 1000;
    }

    /**
     * @description Whether we are currently inside a user scroll session.
     * @returns {Boolean} True if scroll events should be classified as user-initiated.
     * @category State
     */
    isInUserScrollSession () {
        return performance.now() <= this.userScrollSessionUntil();
    }

    /**
     * @description Handles scroll events: classifies them as programmatic /
     * user / foreign, and updates intent only for user-classified ones.
     * @category Event Handling
     */
    onScroll (/*event*/) {
        // ONE snapshot for the whole handler: the jump diagnostic and the
        // at-bottom test both need the same numbers, and re-reading them after
        // any write in between forces layout.
        const geometry = this.scrollGeometry();
        this.logScrollJumpIfNeeded(geometry);
        if (!this.sticksToBottom()) {
            return;
        }
        const now = performance.now();
        this.purgeStalePendingScrolls(now);
        if (!this.consumePendingProgrammaticScroll(geometry)) {
            const byUser = now <= this.userScrollSessionUntil();
            SvScrollTrace.shared().record("scroll", { by: byUser ? "user" : "foreign", from: Math.round(this.lastKnownScrollTop()), top: Math.round(geometry.scrollTop), sh: geometry.scrollHeight, ch: geometry.clientHeight });
            if (byUser) {
                this.revealScrollbar();
                this.setUserScrollSessionUntil(now + this.scrollSessionExtendMs());
                this.updateIntentFromUserScroll(geometry);
            }
            // else: foreign scroll (e.g. browser-native focus scrolling) —
            // change nothing; the current intent re-asserts on the next
            // geometry change
        }
        this.setLastKnownScrollTop(geometry.scrollTop);
        this.pruneUnseenForGeometry(geometry);
        this.updateScrollToBottomButtonForGeometry(geometry);
    }

    /**
     * @description Consumes the pending programmatic-scroll record matching
     * the current scrollTop, if any. Earlier records are dropped too, since
     * their events were coalesced into this one.
     * @returns {Boolean} Whether this scroll event was one of our own writes.
     * @category Event Handling
     */
    consumePendingProgrammaticScroll (geometry) {
        const pending = this.pendingProgrammaticScrolls();
        const top = geometry ? geometry.scrollTop : this.element().scrollTop;
        const index = pending.findIndex((entry) => Math.abs(entry.top - top) <= 1);
        if (index === -1) {
            return false;
        }
        pending.splice(0, index + 1);
        return true;
    }

    /**
     * @description Drops programmatic-scroll records whose events never
     * arrived (coalesced away by the browser).
     * @param {Number} now - Current performance.now() timestamp.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Event Handling
     */
    purgeStalePendingScrolls (now) {
        const pending = this.pendingProgrammaticScrolls();
        while (pending.length && (now - pending[0].at) > this.pendingScrollTtlMs()) {
            pending.shift();
        }
        return this;
    }

    /**
     * @description Updates intent from a user-classified scroll event: the
     * new reading position is preserved, wherever it is.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category State
     */
    updateIntentFromUserScroll (geometry) {
        // Reaching the bottom does NOT re-engage "bottom": that turned a
        // scroll down to the end of a streaming reply into following the
        // stream, so new content moved the viewport. The user's position is
        // always held; only explicit API calls select "bottom".
        const g = geometry || this.scrollGeometry();
        this.setScrollIntent("preserve");
        this.deriveViewportRef(g);
        this.updateFollowingFromUserScroll(g);
        return this;
    }

    /**
     * @description A user scroll makes the reader a reader; reaching the end
     * makes them a follower again. Remembers an upward scroll, which is what
     * lets "Continue to the latest" show.
     * @param {Object} geometry - scrollGeometry() snapshot after the scroll.
     * @returns {SvScrollView}
     * @category State
     */
    updateFollowingFromUserScroll (geometry) {
        const atBottom = this.isAtBottomForGeometry(geometry);
        if (geometry.scrollTop < this.lastKnownScrollTop() - 0.5) {
            this.setHasScrolledUpSinceFollowing(true);
        }
        if (atBottom) {
            this.setHasScrolledUpSinceFollowing(false);
        }
        this.setIsFollowing(atBottom);
        return this;
    }

    /**
     * @description Makes the reader a follower again, without moving the view
     * (a tap on a roll request: what comes next is their own turn).
     * @returns {SvScrollView}
     * @category State
     */
    resumeFollowing () {
        this.setIsFollowing(true);
        this.setHasScrolledUpSinceFollowing(false);
        this.updateScrollToBottomButton();
        return this;
    }

    /**
     * @description Sets the scroll intent, logging transitions when
     * diagnostics are enabled.
     * @param {String} intent - "bottom" or "preserve".
     * @returns {SvScrollView} The SvScrollView instance.
     * @category State
     */
    setScrollIntent (intent) {
        if (this._scrollIntent !== intent) {
            SvScrollTrace.shared().record("intent", { intent });
            if (this.isScrollDebugging()) {
                console.log("[ScrollDebug] " + this.svTypeId() + " intent " + this._scrollIntent + " -> " + intent);
            }
            this._scrollIntent = intent;
        }
        return this;
    }

    // --- geometry changes ---

    /**
     * @description Handles content view mutations (from the content view's
     * MutationObserver).
     * @param {MutationRecord[]} mutations - The mutations that occurred
     * @category Event Handling
     */
    onContentViewMutations (/*mutations*/) {
        // A MutationObserver callback runs as a microtask right after the DOM
        // writes, so measuring there forced a layout per streamed chunk.
        // Coalesce to one pass per frame (the ResizeObserver also covers
        // growth, after layout, where reads are free).
        if (this.isMutationPassScheduled()) {
            return;
        }
        this.setIsMutationPassScheduled(true);
        requestAnimationFrame(() => {
            this.setIsMutationPassScheduled(false);
            this.onContentGeometryChanged();
        });
    }

    /**
     * @description Handles any geometry change (mutation or resize) by
     * re-applying the current intent. Geometry changes never CHANGE intent.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Event Handling
     */
    onContentGeometryChanged () {
        this.applyScrollIntent();
        return this;
    }

    // --- applying intent ---

    /**
     * @description Applies the current intent to the scroll position:
     * "bottom" pins to the natural content bottom, "preserve" restores the
     * reading position. Suppressed (and retried shortly after) while the
     * user is actively scrolling away from the bottom, so we never fight a
     * gesture in progress.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    applyScrollIntent () {
        if (!this.sticksToBottom()) {
            return this;
        }
        // READ ONCE, then write. This runs on every content geometry change —
        // including a keystroke resizing the chat input — and it used to read
        // scrollHeight/clientHeight/scrollTop (and a computed padding) between a
        // scrollTop write and a button display write, forcing synchronous layout
        // several times per event.
        const geometry = this.scrollGeometry();
        if (this.isInUserScrollSession() && !this.isAtBottomForGeometry(geometry)) {
            this.scheduleIntentRetry();
            return this;
        }
        // Read phase continued: the tiles that appeared since the last pass (the
        // first one after landing ends the landing pin, so it is noticed before
        // the intent is read), the anchor's and the reference tile's positions.
        // No writes before this.
        const arrivals = this.noticeArrivals(geometry);
        const isBottom = this.scrollIntent() === "bottom";
        const anchorTop = this.anchorTileTop();
        const refTarget = isBottom || this.isGliding() ? null : this.viewportRefTarget();
        this.pruneUnseenForGeometry(geometry); // reads only the unseen tiles' positions
        // Write phase.
        const g = this.applyRunwayPadding(geometry, anchorTop, refTarget);
        let scrollTopAfter = g.scrollTop;
        if (this.isGliding()) {
            // the glide owns scrollTop
        } else if (isBottom) {
            scrollTopAfter = this.programmaticScrollTo(g.naturalHeight - g.clientHeight, g);
        } else {
            scrollTopAfter = this.restoreViewportPosition(g, refTarget);
        }
        const after = Object.assign({}, g, { scrollTop: scrollTopAfter });
        this.actOnArrivals(arrivals, after);
        // The button decision uses the position we just WROTE, not a re-read: the
        // pre-write snapshot would be stale (showing the button for a frame after
        // pinning to the bottom), and re-measuring would force layout.
        this.updateScrollToBottomButtonForGeometry(after);
        return this;
    }

    // --- the runway (bottom padding) ---

    /**
     * @description The anchored tile's top (content px), or null when nothing
     * is anchored or its tile is gone. One layout read, in the read phase.
     * @returns {Number|null}
     * @category Calculation
     */
    anchorTileTop () {
        const tile = this.isAnchored() ? this.tileStandingFor(this.anchorNode()) : null;
        if (tile && tile.node() !== this.anchorNode()) {
            this.setAnchorNode(tile.node()); // the anchored message was replaced by its copy (a client's echo, then the host's)
        }
        return tile ? tile.element().offsetTop : null;
    }

    /**
     * @description The bottom padding for this geometry: as much as holding the
     * anchored tile at the top needs; else whatever blank is still on screen
     * (so nothing visible moves); and never less than holding the reading
     * position needs (content that shrank under a view at the end must not
     * make the browser clamp scrollTop).
     * @param {Object} geometry - scrollGeometry() snapshot.
     * @param {Number|null} anchorTop - anchorTileTop().
     * @param {Number|null} refTarget - viewportRefTarget(), or null.
     * @param {Number} currentPadding - the padding now.
     * @returns {Number} px
     * @category Calculation
     */
    runwayPaddingFor (geometry, anchorTop, refTarget, currentPadding) {
        const room = (top) => top + geometry.clientHeight - geometry.naturalHeight;
        const need = anchorTop === null ? 0 : Math.max(0, room(anchorTop));
        const visible = Math.max(0, room(geometry.scrollTop));
        let padding = Math.max(need, Math.min(visible, currentPadding));
        if (refTarget !== null) {
            padding = Math.max(padding, room(refTarget));
        }
        return Math.max(0, Math.ceil(padding));
    }

    /**
     * @description Writes the runway padding for this geometry if it changed,
     * and returns the geometry as it is after the write.
     * @returns {Object} geometry with the new scrollHeight
     * @category Scrolling
     */
    applyRunwayPadding (geometry, anchorTop, refTarget) {
        const current = this.anchorPaddingPx();
        const padding = this.runwayPaddingFor(geometry, anchorTop, refTarget, current);
        if (padding !== current) {
            SvScrollTrace.shared().record("runway", { px: padding, was: current });
            this.setAnchorPaddingPx(padding);
        }
        return Object.assign({}, geometry, { scrollHeight: geometry.naturalHeight + padding });
    }

    // --- glides: the one programmatic motion ---

    /**
     * @description Whether a glide is in flight.
     * @returns {Boolean}
     * @category Scrolling
     */
    isGliding () {
        return this.glide() !== null;
    }

    /**
     * @description Scrolls to target over durationMs, eased, one write per
     * frame. While it runs nothing else writes scrollTop; a user gesture ends
     * it. When it lands, the position becomes the reading position.
     * @param {Number} target - scrollTop to reach.
     * @param {Number} durationMs
     * @param {Number} fromTop - unused: the glide starts from where the view is on its first frame (kept for callers that pass their snapshot).
     * @returns {SvScrollView}
     * @category Scrolling
     */
    glideTo (target, durationMs, fromTop) {
        const isNew = !this.isGliding();
        if (this.isTracing()) {
            SvScrollTrace.shared().record("glide", { to: Math.round(target), from: Math.round(this.element().scrollTop), ms: durationMs, isNew, why: SvScrollTrace.shared().callerSummary() });
        }
        // "from" is taken on the first frame, from where the view really is then
        // (content can change between the caller's snapshot and that frame).
        this.setGlide({ from: null, to: target, start: null, duration: durationMs });
        if (isNew) {
            requestAnimationFrame(() => this.stepGlide());
        }
        return this;
    }

    /**
     * @description One frame of the glide: one read phase, one write.
     * @returns {SvScrollView}
     * @category Scrolling
     */
    stepGlide () {
        const glide = this.glide();
        if (!glide) {
            return this;
        }
        if (glide.from === null) {
            glide.from = this.element().scrollTop; // read, before this frame's write
            glide.start = performance.now();
        }
        const p = Math.min(1, (performance.now() - glide.start) / glide.duration);
        const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        const top = this.programmaticScrollTo(glide.from + (glide.to - glide.from) * eased);
        if (p < 1) {
            requestAnimationFrame(() => this.stepGlide());
        } else {
            this.setGlide(null);
            this.deriveViewportRef({ scrollTop: top });
            SvScrollTrace.shared().record("glideEnd", { top: Math.round(top) });
        }
        return this;
    }

    /**
     * @description One snapshot of everything the intent logic needs, taken in a
     * single read phase so no write can sit between two reads.
     * @returns {Object} { scrollTop, clientHeight, scrollHeight, naturalHeight }
     * @category Calculation
     */
    scrollGeometry () {
        const e = this.element();
        const scrollTop = e.scrollTop;
        const clientHeight = e.clientHeight;
        const scrollHeight = e.scrollHeight;
        return {
            scrollTop: scrollTop,
            clientHeight: clientHeight,
            scrollHeight: scrollHeight,
            naturalHeight: scrollHeight - this.anchorPaddingPx() // tracked, not measured
        };
    }

    /**
     * @description isAtBottom() against an existing snapshot.
     * @param {Object} geometry
     * @returns {Boolean}
     * @category Calculation
     */
    isAtBottomForGeometry (geometry) {
        const difference = geometry.naturalHeight - (geometry.scrollTop + geometry.clientHeight);
        return difference <= this.computeScrollTolerance();
    }

    /**
     * @description Schedules a deferred applyScrollIntent() for after the
     * user scroll session ends.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    scheduleIntentRetry () {
        if (!this.hasPendingIntentRetry()) {
            this.setHasPendingIntentRetry(true);
            this.addWeakTimeout(() => {
                this.setHasPendingIntentRetry(false);
                this.applyScrollIntent();
            }, this.scrollSessionExtendMs() + 50);
        }
        return this;
    }

    /**
     * @description Writes scrollTop (clamped), recording the write so the
     * resulting scroll event is classified as programmatic. All scroll
     * position writes MUST go through this method.
     * @param {Number} target - The desired scrollTop.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    programmaticScrollTo (target, geometry) {
        const e = this.element();
        // Reuse the caller's snapshot when it has one: measuring here after the
        // caller's own writes is how a single scroll adjustment turned into
        // several forced layouts.
        const g = geometry || this.scrollGeometry();
        const clamped = Math.max(0, Math.min(target, g.scrollHeight - g.clientHeight));
        if (Math.abs(g.scrollTop - clamped) >= 1) {
            this.traceWrite(g, clamped, target);
            e.scrollTop = clamped;
            this.pendingProgrammaticScrolls().push({ top: clamped, at: performance.now() });
            this.setLastWrittenScrollTop(clamped);
            return clamped;
        }
        return g.scrollTop; // unchanged
    }

    /**
     * @description Records a programmatic scrollTop write: from, to, asked, why.
     * @param {Object} g - the geometry it was decided from
     * @param {Number} to
     * @param {Number} target
     * @returns {SvScrollView}
     * @category Diagnostics
     */
    traceWrite (g, to, target) {
        const trace = SvScrollTrace.shared();
        if (trace.isEnabled()) {
            trace.record("write", { from: Math.round(g.scrollTop), to: Math.round(to), asked: Math.round(target), sh: g.scrollHeight, ch: g.clientHeight, why: trace.callerSummary(1) });
        }
        return this;
    }

    /**
     * @description Whether the scroll trace is recording.
     * @returns {Boolean}
     * @category Diagnostics
     */
    isTracing () {
        return SvScrollTrace.shared().isEnabled();
    }

    /**
     * @description The scrollTop this view last wrote, so post-write decisions can
     * use it instead of reading the DOM back.
     * @param {Number} v
     * @returns {SvScrollView}
     * @category State
     */
    setLastWrittenScrollTop (v) {
        this._lastWrittenScrollTop = v;
        return this;
    }

    // --- viewport reference (reading position) ---

    /**
     * @description Records which tile is at the top of the viewport and its
     * offset, as the reference "preserve" intent restores against. Called
     * only from user-classified scrolls and anchor seeding — never from
     * transient layout states.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category State
     */
    deriveViewportRef (geometry) {
        const contentView = this.contentView();
        if (!contentView) {
            return this;
        }
        // The per-tile offsetTop/offsetHeight reads below are unavoidable — finding
        // the reference tile IS a measurement — but scrollTop comes from the
        // caller's snapshot so this never re-reads it after a write.
        const scrollTop = geometry ? geometry.scrollTop : this.element().scrollTop;
        const tile = this.firstTileBelow(scrollTop + 1) || this.lastRenderedTile();
        if (tile && tile.node && tile.node()) {
            // In the anchor padding, below every tile, the LAST tile is the
            // reference (a negative offset). Keeping the previous reference
            // instead pulled the reader back up to it on the next change.
            this.setViewportRefNode(tile.node());
            this.setViewportRefOffset(tile.element().offsetTop - scrollTop);
        }
        return this;
    }

    /**
     * @description The first connected tile whose bottom edge is below y.
     * @param {Number} y - A content offset (px).
     * @returns {SvDomView|undefined} The tile, if any.
     * @category State
     */
    firstTileBelow (y) {
        return this.contentView().subviews().find((tile) => {
            const te = tile.element();
            return te.isConnected && (te.offsetTop + te.offsetHeight > y);
        });
    }

    /**
     * @description The last connected tile that takes up space — a hidden
     * (display: none) tile reports offsetTop 0, so it cannot be a reference.
     * @returns {SvDomView|undefined} The tile, if any.
     * @category State
     */
    lastRenderedTile () {
        return this.contentView().subviews().slice().reverse().find((tile) => {
            const te = tile.element();
            return te.isConnected && te.offsetHeight > 0;
        });
    }

    /**
     * @description The connected tile showing aNode, if any.
     * @param {SvNode} aNode
     * @returns {SvDomView|null} The tile or null.
     * @category State
     */
    tileForNode (aNode) {
        const contentView = this.contentView();
        if (!aNode || !contentView || !contentView.subviewForNode) {
            return null;
        }
        const tile = contentView.subviewForNode(aNode);
        return (tile && tile.element().isConnected) ? tile : null;
    }

    /**
     * @description The reference tile, if it currently exists in the DOM.
     * @returns {SvDomView|null} The reference tile or null.
     * @category State
     */
    viewportRefTile () {
        const tile = this.tileStandingFor(this.viewportRefNode());
        if (tile && tile.node() !== this.viewportRefNode()) {
            this.setViewportRefNode(tile.node()); // the reference was replaced by its copy
        }
        return tile;
    }

    /**
     * @description The scrollTop that keeps the reference tile at its viewport
     * offset, or null if there is no reference tile. One layout read.
     * @returns {Number|null}
     * @category State
     */
    viewportRefTarget () {
        const tile = this.viewportRefTile();
        return tile ? tile.element().offsetTop - this.viewportRefOffset() : null;
    }

    /**
     * @description Whether the content view currently has any tile in the DOM.
     * False means a view re-sync has torn tiles down and not yet rebuilt them.
     * @returns {Boolean} Whether live tiles exist.
     * @category State
     */
    contentHasConnectedTiles () {
        const contentView = this.contentView();
        if (!contentView) {
            return false;
        }
        return contentView.subviews().some((sv) => sv.element().isConnected);
    }

    /**
     * @description Restores the scroll position so the reference tile keeps
     * its viewport offset. If the reference tile is gone but other tiles are
     * live, the reference was deleted or hidden — re-derive it from wherever
     * the viewport is now. If no tiles are live we are mid-teardown: keep
     * everything and wait for the rebuild to trigger the next apply.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    restoreViewportPosition (geometry, refTarget) {
        const g = geometry || this.scrollGeometry();
        const target = refTarget === undefined ? this.viewportRefTarget() : refTarget;
        if (target === null) {
            if (this.contentHasConnectedTiles()) {
                this.deriveViewportRef();
            }
            return g.scrollTop;
        }
        const clamped = Math.max(0, Math.min(target, g.scrollHeight - g.clientHeight));
        if (this.isTracing() && Math.abs(g.scrollTop - clamped) >= 1) {
            SvScrollTrace.shared().record("restore", { ref: this.viewportRefNode() ? this.viewportRefNode().svType() : null, offset: Math.round(this.viewportRefOffset()), to: Math.round(clamped) });
        }
        if (this.isScrollDebugging() && Math.abs(g.scrollTop - clamped) > 1) {
            console.log("[ScrollDebug] " + this.svTypeId() + ".restoreViewportPosition() " + g.scrollTop + " -> " + clamped +
                " (ref " + this.viewportRefNode().svTypeId() + " offset " + this.viewportRefOffset() + ")");
        }
        return this.programmaticScrollTo(target, g);
    }

    // --- position measurements ---

    /**
     * @description The content height excluding any anchor padding — the
     * height of what the user perceives as the content.
     * @returns {Number} The natural scroll height in pixels.
     * @category Calculation
     */
    naturalScrollHeight () {
        return this.element().scrollHeight - this.anchorPaddingPx();
    }

    /**
     * @description The bottom padding currently applied to the content view
     * for anchor mode.
     * @returns {Number} The padding in pixels.
     * @category Calculation
     */
    anchorPaddingPx () {
        // The tracked value, NOT a computed-style read. This view is the only
        // writer of that padding (three call sites below), so it can remember
        // what it set. Reading it back cost a getComputedStyle, and
        // applyScrollIntent asks for it four times per call — interleaved with a
        // scrollTop write and a button display write, which is what turned every
        // content resize into a run of forced layouts. Typing in the chat input
        // resizes the content, so that ran on keystrokes.
        if (this._anchorPaddingPx === undefined) {
            // Measured ONCE, in case a stylesheet set it before we ever did —
            // reporting 0 for real padding would overstate naturalScrollHeight and
            // bring back the slam-to-bottom class of bug. Every write after this
            // goes through setAnchorPaddingPx, so this never measures again.
            const contentView = this.contentView();
            this._anchorPaddingPx = contentView ? (parseFloat(contentView.paddingBottom()) || 0) : 0;
        }
        return this._anchorPaddingPx;
    }

    /**
     * @description Writes the content view's bottom padding and remembers it, so
     * anchorPaddingPx() never has to measure.
     * @param {Number} px
     * @returns {SvScrollView}
     * @category DOM
     */
    setAnchorPaddingPx (px) {
        const contentView = this.contentView();
        const value = Math.max(0, Math.ceil(px || 0));
        this._anchorPaddingPx = value;
        if (contentView) {
            contentView.setPaddingBottom(value + "px");
        }
        return this;
    }

    /**
     * @description Checks if the viewport is at the bottom of the natural
     * content (anchor padding excluded).
     * @returns {Boolean} Whether the view is at the bottom
     * @category State
     */
    isAtBottom () {
        return this.isAtBottomForGeometry(this.scrollGeometry());
    }

    /**
     * @description Computes the scroll tolerance
     * @returns {Number} The computed scroll tolerance
     * @category Calculation
     */
    computeScrollTolerance () {
        return 2; // "at the bottom": within 2px (subpixel slack) of the natural end
    }

    // --- explicit intent API ---

    /**
     * @description Pins the viewport to the bottom: clears any anchor state
     * and padding, sets "bottom" intent, and applies it immediately.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    pinToBottom () {
        this.setIsAnchored(false);
        this.setAnchorNode(null);
        this.clearAnchorPadding();
        this.setGlide(null);
        this.setIsFollowing(true);
        this.setHasScrolledUpSinceFollowing(false);
        this.setScrollIntent("bottom");
        this.applyScrollIntent();
        return this;
    }

    /**
     * @description Smooth-scrolls to the bottom (scroll-to-bottom button),
     * setting "bottom" intent up front so streaming during the animation
     * cannot fight it.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    scrollToBottomSmooth () {
        // "Continue to the latest": one glide to the natural end (never into the
        // runway), and the reader follows again. Intent stays "preserve", so
        // what arrives next is followed, not pinned to.
        const g = this.scrollGeometry();
        this.setIsFollowing(true);
        this.setHasScrolledUpSinceFollowing(false);
        this.setScrollIntent("preserve");
        this.glideTo(Math.max(0, g.naturalHeight - g.clientHeight), this.linkGlideMs(), g.scrollTop);
        this.updateScrollToBottomButtonForGeometry(Object.assign({}, g, { scrollTop: g.naturalHeight - g.clientHeight }));
        return this;
    }

    /**
     * @description How long the continue link's glide takes.
     * @returns {Number} ms
     * @category Configuration
     */
    linkGlideMs () {
        return 450;
    }

    /**
     * @description Resets scroll state for newly displayed content (the
     * content view was bound to a different node): conversations open pinned
     * to the bottom.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    resetForNewContent () {
        SvScrollTrace.shared().noteLanding(this.contentView() ? this.contentView().node() : null);
        this.setIsAnchored(false);
        this.clearAnchorPadding();
        this.setViewportRefNode(null);
        this.setViewportRefOffset(0);
        this.setAnchorNode(null);
        this.setGlide(null);
        this.setPendingProgrammaticScrolls([]);
        this.setUserScrollSessionUntil(0);
        this.setIsFollowing(true);
        this.setHasScrolledUpSinceFollowing(false);
        this.setNoticedNodes(new Set());
        this.setShownPlacedKeys(new Set());
        this.setUnseenNodes([]);
        this.setPendingAnchorNode(null);
        this.setLandedAt(null);
        this.setScrollIntent("bottom");
        this.applyScrollIntent();
        return this;
    }

    // --- scroll-to-bottom button ---

    /**
     * @description Updates the visibility of the scroll-to-bottom button.
     * Shows when not at bottom and content overflows; hides when at bottom
     * or when the viewport is inside the anchor padding area.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category UI
     */
    updateScrollToBottomButton () {
        return this.updateScrollToBottomButtonForGeometry(this.scrollGeometry());
    }

    /**
     * @description The button decision from an existing snapshot, so callers that
     * already measured do not measure again after their own writes.
     * @param {Object} geometry
     * @returns {SvScrollView}
     * @category UI
     */
    updateScrollToBottomButtonForGeometry (geometry) {
        const button = this.scrollToBottomButton();
        if (button) {
            const linkShows = this.linkShowsForGeometry(geometry);
            const unseenLabel = this.unseenLabel();
            button.displayUnseenLabel(unseenLabel);
            button.displayLink(linkShows || !unseenLabel);
            const shouldShow = linkShows || unseenLabel !== null;
            if (this.isScrollDebugging() && this.lastContinueLinkDecision() !== shouldShow) {
                // Gated FIRST, and built entirely from the snapshot in hand —
                // no reads. Logs only decision CHANGES, so a slow-to-appear
                // link leaves exactly the transition (or its absence) behind.
                this.setLastContinueLinkDecision(shouldShow);
                console.log("[ScrollDebug] " + this.svTypeId() + " continue-link " + (shouldShow ? "SHOW" : "hide")
                    + " scrollTop " + Math.round(geometry.scrollTop)
                    + " clientH " + Math.round(geometry.clientHeight)
                    + " scrollH " + Math.round(geometry.scrollHeight)
                    + " naturalH " + Math.round(geometry.naturalHeight)
                    + " anchorPad " + Math.round(this.anchorPaddingPx())
                    + " intent " + this.scrollIntent()
                    + " anchored " + this.isAnchored());
            }
            if (shouldShow) {
                button.showButton();
            } else {
                button.hideButton();
            }
        }
        return this;
    }

    /**
     * @description Whether "Continue to the latest" shows: only once the reader
     * has scrolled up since they were last following, never at the bottom, and
     * only when there is more than a screen of content. New content arriving
     * below never shows it by itself.
     * @param {Object} geometry
     * @returns {Boolean}
     * @category UI
     */
    linkShowsForGeometry (geometry) {
        return this.hasScrolledUpSinceFollowing()
            && !this.isAtBottomForGeometry(geometry)
            && geometry.naturalHeight > geometry.clientHeight;
    }

    // --- anchor scroll ---

    /**
     * @description Scrolls so the given subview sits at the top of the
     * viewport and engages anchor mode: bottom padding makes room to hold it
     * there while its response streams in below, and the subview becomes the
     * viewport reference for "preserve" intent.
     * @param {SvDomView} aSubview - The subview to anchor at the top.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    anchorOnSubview (aSubview) {
        this.setIsFollowing(true);
        this.setHasScrolledUpSinceFollowing(false);
        this.setScrollIntent("preserve");
        if (!aSubview) {
            this.setIsAnchored(true);
            this.programmaticScrollTo(0);
            this.setViewportRefNode(null);
            this.updateScrollToBottomButton();
            return this;
        }
        const node = aSubview.node ? aSubview.node() : null;
        this.setAnchorNode(node);
        this.setIsAnchored(true);
        this.setPendingAnchorNode(null);
        // read once, then write: the runway first, so the target is reachable
        const geometry = this.scrollGeometry();
        const offsetTop = aSubview.element().offsetTop;
        const g = this.applyRunwayPadding(geometry, offsetTop, null);
        if (node) {
            this.setViewportRefNode(node);
            this.setViewportRefOffset(0);
        }
        SvScrollTrace.shared().record("anchor", { node: node ? node.svType() : null, top: Math.round(offsetTop), from: Math.round(g.scrollTop), h: this.isTracing() ? aSubview.element().offsetHeight : null });
        this.moveToAnchor(offsetTop, g);
        if (this.isScrollDebugging()) {
            // Gated, and built from values already in hand.
            console.log("[ScrollDebug] " + this.svTypeId() + ".anchorOnSubview(" + aSubview.svTypeId() + ")" +
                " offsetTop " + offsetTop + " from scrollTop " + g.scrollTop);
        }
        this.updateScrollToBottomButtonForGeometry(Object.assign({}, g, { scrollTop: offsetTop }));
        return this;
    }

    /**
     * @description The one move a send makes: a short glide, or a jump when the
     * message is more than two screens away (a glide that long reads as a
     * blur) or when sends should not glide (sendGlides()).
     * @param {Number} target - the anchored tile's top.
     * @param {Object} geometry - after the runway was applied.
     * @returns {SvScrollView}
     * @category Scrolling
     */
    moveToAnchor (target, geometry) {
        const far = Math.abs(target - geometry.scrollTop) > 2 * geometry.clientHeight;
        if (far || !this.sendGlides()) {
            this.setGlide(null);
            this.programmaticScrollTo(target, geometry);
        } else {
            this.glideTo(target, this.sendGlideMs(), geometry.scrollTop);
        }
        return this;
    }

    /**
     * @description Whether a send glides to the top (true) or snaps there.
     * @returns {Boolean}
     * @category Configuration
     */
    sendGlides () {
        return this.followsNarration();
    }

    /**
     * @description Whether the content is followed as it is narrated on this
     * device (SvNarratedContentProtocol; content that does not conform is
     * followed, as before). When it is not, nothing moves the view by
     * itself: a send snaps to the top, and what appears later (a roll card, a
     * picture) gets its line in the strip instead of a glide.
     * @returns {Boolean}
     * @category Configuration
     */
    followsNarration () {
        const cv = this.contentView();
        const node = cv && cv.node ? cv.node() : null;
        const narrated = !!node && node.conformsToProtocol(SvNarratedContentProtocol); // a content view's node: always an SvNode
        return !narrated || node.subviewsFollowNarration();
    }

    /**
     * @description How long the send glide takes.
     * @returns {Number} ms
     * @category Configuration
     */
    sendGlideMs () {
        return 320;
    }

    /**
     * @description Disengages anchor mode without moving the viewport: the
     * runway is no longer sized to hold the anchor, only to keep what is on
     * screen. Called when the anchored exchange's response completes.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    releaseAnchor () {
        if (!this.isAnchored()) {
            return this;
        }
        SvScrollTrace.shared().record("release", {});
        if (this.isScrollDebugging()) {
            console.log("[ScrollDebug] " + this.svTypeId() + ".releaseAnchor() scrollTop " + this.element().scrollTop);
        }
        this.setIsAnchored(false);
        this.setAnchorNode(null);
        // Stays "preserve" even at the bottom: pinning here made late content
        // (an image finishing, a roll's follow-up narration) move the viewport.
        // The next pass drops the runway to the blank still on screen; it is not
        // sized here, in the completion tick, where the completion's own layout
        // change (the streaming dots going) had not landed and the browser
        // clamped scrollTop by their height.
        this.applyScrollIntent();
        return this;
    }

    /**
     * @description Removes the anchor padding from the content view.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Scrolling
     */
    clearAnchorPadding () {
        const contentView = this.contentView();
        if (contentView && this.anchorPaddingPx() !== 0) {
            this.setAnchorPaddingPx(0);
        }
        return this;
    }

    // --- diagnostics ---

    /**
     * @description Scroll-jump diagnostic — ALWAYS ON. Fires only on a move
     * larger than a screenful between scroll events, so it is silent in
     * normal use; when a "jumped back to earlier messages" bug strikes, the
     * console names the state at the jump.
     * @returns {SvScrollView} The SvScrollView instance.
     * @category Diagnostics
     */
    logScrollJumpIfNeeded (geometry) {
        const last = this.jumpLogLastScrollTop();
        // Uses the caller's snapshot. Measuring here would add two reads to every
        // scroll event just to decide whether to log — and onScroll goes on to
        // measure the same values anyway.
        const e = { scrollTop: geometry.scrollTop, clientHeight: geometry.clientHeight,
            scrollHeight: geometry.scrollHeight };
        if (last !== null && Math.abs(e.scrollTop - last) > e.clientHeight) {
            console.log("[ScrollDebug] " + this.svTypeId() + " JUMP " + last + " -> " + e.scrollTop +
                " (scrollHeight " + e.scrollHeight + ", clientHeight " + e.clientHeight +
                ", intent " + this.scrollIntent() +
                ", isAnchored " + this.isAnchored() +
                ", refNode " + (this.viewportRefNode() ? this.viewportRefNode().svTypeId() : "null") +
                ", inUserSession " + this.isInUserScrollSession() + ")");
        }
        this.setJumpLogLastScrollTop(e.scrollTop);
        return this;
    }

}.initThisClass());
