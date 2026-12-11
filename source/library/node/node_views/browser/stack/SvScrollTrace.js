"use strict";

/**
 * @module library.node.node_views.browser.stack
 */

/**
 * @class SvScrollTrace
 * @extends ProtoClass
 * @classdesc A field recorder for the chat scroll: what moved the view, and
 * why, on a real player's device. Off unless enabled — by the app (a
 * development build) or by `scrolltrace=1` anywhere in the page URL.
 *
 * While on, the chat scroller (SvChatScroller) records into a ring buffer:
 * every scrollTop write (from, to, target, reason, caller), every input and
 * the mode it caused, every scroll event classified (ours / user / browser),
 * layout passes (sizes, compensation), the spacer, mode changes, the spring
 * and the scrollbar; the app adds its own events (a roll, the dice, the
 * Theatre).
 *
 * Every few seconds (and when the page is hidden) the new events are posted
 * in a batch to the page's own origin at endpointPath() (default
 * /log_scroll_trace), with the trace's context id (the app sets it: a
 * session id) so the server's log line can be found by it. Nothing in a
 * batch names the player.
 *
 * Recording is cheap when off: record() returns at once. Outside a real
 * browser (a headless table host runs this code in Node) it never turns on:
 * enable() is a no-op there, unless a test allows it (allowsHeadless).
 */
(class SvScrollTrace extends ProtoClass {

    static initClass () {
        this.setIsSingleton(true);
    }

    initPrototypeSlots () {
        {
            const slot = this.newSlot("isEnabled", false);
            slot.setSlotType("Boolean");
        }
        {
            const slot = this.newSlot("allowsHeadless", false); // tests only: record in Node (no window, no document)
            slot.setSlotType("Boolean");
        }
        {
            const slot = this.newSlot("events", null); // the ring buffer
            slot.setSlotType("Array");
        }
        {
            const slot = this.newSlot("sentCount", 0); // events already posted (of all ever recorded)
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("recordedCount", 0); // events ever recorded
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("batchSeq", 0);
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("contextId", null); // set by the app: whose trace this is (a session id)
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("landedNode", null); // the content the scroll view last landed on
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("contextResolver", null); // set by the app: landed node -> its context id (a session id)
            slot.setSlotType("Function");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("buildLabel", null); // set by the app: which build recorded it
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("flushTimer", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
    }

    init () {
        super.init();
        this.setEvents([]);
        return this;
    }

    /**
     * @description Turns recording on when the page URL asks for it
     * (`scrolltrace=1`, in the query or after the hash).
     * @returns {SvScrollTrace}
     * @category Configuration
     */
    enableIfAskedByUrl () {
        if (typeof location !== "undefined" && /[?&#]scrolltrace=1\b/.test(location.href)) {
            this.enable();
        }
        return this;
    }

    /**
     * @description Starts recording (and the batch sender).
     * @returns {SvScrollTrace}
     * @category Configuration
     */
    enable () {
        if (!this.isEnabled() && (this.allowsHeadless() || SvChatScroller.isInRealBrowser())) {
            this.setIsEnabled(true);
            this.startFlushing();
            const [w, h] = this.viewportSize() || [null, null];
            this.record("trace", { on: true, w: w, h: h, dpr: globalThis.devicePixelRatio || null, ua: typeof navigator !== "undefined" ? String(navigator.userAgent).slice(0, 160) : null });
        }
        return this;
    }

    /**
     * @description The window's size, or null with no window (a headless
     * host has a window shim without one).
     * @returns {Array|null} [width, height]
     * @category Recording
     */
    viewportSize () {
        return SvChatScroller.isInRealBrowser() ? [globalThis.innerWidth, globalThis.innerHeight] : null;
    }

    /**
     * @description How many events the buffer keeps.
     * @returns {Number}
     * @category Configuration
     */
    maxEvents () {
        return 4000;
    }

    /**
     * @description Where batches go, on the page's origin.
     * @returns {String}
     * @category Configuration
     */
    endpointPath () {
        return "/log_scroll_trace";
    }

    /**
     * @description How often new events are posted.
     * @returns {Number} ms
     * @category Configuration
     */
    flushIntervalMs () {
        return 4000;
    }

    /**
     * @description How many events one batch carries at most.
     * @returns {Number}
     * @category Configuration
     */
    maxBatchEvents () {
        return 400;
    }

    /**
     * @description Records one event (nothing when off).
     * @param {String} kind - e.g. "write", "scroll", "input", "spring"
     * @param {Object} [data]
     * @returns {SvScrollTrace}
     * @category Recording
     */
    record (kind, data) {
        if (!this.isEnabled()) {
            return this;
        }
        const event = Object.assign({ t: Math.round(performance.now()), k: kind }, data || {});
        const events = this.events();
        events.push(event);
        this.setRecordedCount(this.recordedCount() + 1);
        if (events.length > this.maxEvents()) {
            events.splice(0, events.length - this.maxEvents());
        }
        return this;
    }

    /**
     * @description The code that asked for what is being recorded: a few
     * frames of the call stack, function names only (only computed when on).
     * @param {Number} [skip] - frames to skip above the caller
     * @returns {String|null}
     * @category Recording
     */
    callerSummary (skip) {
        if (!this.isEnabled()) {
            return null;
        }
        const lines = String(new Error().stack || "").split("\n").slice(2 + (skip || 0), 7 + (skip || 0));
        return lines.map((l) => {
            const m = l.trim().match(/^at (?:async )?([^ (]+)/);
            return m ? m[1].replace(/^Sv(Stack)?ScrollView\.|^SvChatScroller\./, "") : "?";
        }).join("<");
    }

    /**
     * @description The scroll view landed on new content: the trace's context
     * follows it (through the app's contextResolver).
     * @param {SvNode|null} node
     * @returns {SvScrollTrace}
     * @category Recording
     */
    noteLanding (node) {
        this.setLandedNode(node || null);
        this.record("land", { node: node ? node.svType() : null, context: this.currentContextId() });
        return this;
    }

    /**
     * @description Whose trace this is now: the context id set explicitly, or
     * the one the app resolves from the content last landed on.
     * @returns {String|null}
     * @category Recording
     */
    currentContextId () {
        if (this.contextId()) {
            return this.contextId();
        }
        const resolver = this.contextResolver();
        const node = this.landedNode();
        if (!resolver || !node) {
            return null;
        }
        try {
            return resolver(node) || null;
        } catch (e) {
            return null;
        }
    }

    // --- sending ---

    startFlushing () {
        if (this.flushTimer() === null && SvChatScroller.isInRealBrowser()) {
            this.setFlushTimer(setInterval(() => this.flush(false), this.flushIntervalMs()));
            // A raw listener (a framework diagnostic, like SvScrollView's input
            // timestamps): the last events go out as the page is hidden.
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "hidden") {
                    this.flush(true);
                }
            });
        }
        return this;
    }

    /**
     * @description The events recorded since the last batch (those the ring
     * buffer still holds), at most maxBatchEvents().
     * @returns {Array}
     * @category Sending
     */
    unsentEvents () {
        const events = this.events();
        const unsent = Math.min(events.length, this.recordedCount() - this.sentCount());
        return events.slice(events.length - unsent, events.length - unsent + this.maxBatchEvents());
    }

    /**
     * @description Posts the next batch, if there is one. Best effort: a
     * failure drops the batch, never the page's work.
     * @param {Boolean} isLeaving - the page is being hidden (keepalive)
     * @returns {SvScrollTrace}
     * @category Sending
     */
    flush (isLeaving) {
        const batch = this.unsentEvents();
        if (batch.length === 0) {
            return this;
        }
        const skipped = Math.max(0, (this.recordedCount() - this.sentCount()) - this.events().length);
        this.setSentCount(this.sentCount() + skipped + batch.length);
        this.setBatchSeq(this.batchSeq() + 1);
        const body = JSON.stringify(this.batchJson(batch, skipped));
        if (!SvChatScroller.isInRealBrowser()) {
            return this;
        }
        try {
            fetch(location.origin + this.endpointPath(), { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: !!isLeaving }).catch(() => {});
        } catch (e) {
            // never let the recorder break the page
        }
        return this;
    }

    /**
     * @description One batch: whose trace, which build, where in it, the events.
     * @param {Array} batch
     * @param {Number} skipped - events the ring buffer dropped before they were sent
     * @returns {Object}
     * @category Sending
     */
    batchJson (batch, skipped) {
        return {
            sessionId: this.currentContextId(),
            seq: this.batchSeq(),
            build: this.buildLabel(),
            viewport: this.viewportSize(),
            skipped: skipped,
            events: batch
        };
    }

}.initThisClass());
