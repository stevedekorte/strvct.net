/**
 * @module library.view.webbrowser
 */

"use strict";

/**
 * @class SvNavigationTimer
 * @extends ProtoClass
 * @classdesc Measures what the user waits for after tapping a tile
 * (Plans/Navigation Feedback). Off by default; load with "?navtiming=1"
 * (anywhere in the url, after the hash is fine) and tap around. Each tap logs
 * one line, and in the console:
 *
 *     SvNavigationTimer.shared().report()   // a table, and the text to copy
 *     SvNavigationTimer.shared().reset()    // forget what was measured
 *
 * Only a tap is timed. Navigation from code and from the arrow keys is not.
 *
 * The times are wall-clock: a debugger paused at a breakpoint counts as a
 * slow tap, so measure without breakpoints.
 *
 * Loading is measured through SvObjectPool.setLoadMeter(), so the model layer
 * knows nothing of this class.
 */
(class SvNavigationTimer extends ProtoClass {

    static initClass () {
        this.setIsSingleton(true);
    }

    initPrototypeSlots () {
        {
            const slot = this.newSlot("timings", null);
            slot.setSlotType("Array");
        }
        /**
         * @member {SvTapTiming} current - the tap being measured
         */
        {
            const slot = this.newSlot("current", null);
            slot.setSlotType("SvTapTiming");
            slot.setAllowsNullValue(true);
        }
        /**
         * @member {Number} loadDepth - loads nest; only the outermost is timed
         */
        {
            const slot = this.newSlot("loadDepth", 0);
            slot.setSlotType("Number");
        }
        /**
         * @member {WeakSet} visitedNodes - nodes tapped since the page loaded
         */
        {
            const slot = this.newSlot("visitedNodes", null);
            slot.setSlotType("WeakSet");
        }
        {
            const slot = this.newSlot("mutationObserver", null);
            slot.setSlotType("MutationObserver");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("settleTimeoutId", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
        /**
         * @member {Number} quietMs - content counts as settled after this long without a change
         */
        {
            const slot = this.newSlot("quietMs", 1000);
            slot.setSlotType("Number");
        }
        /**
         * @member {Number} maxSettleMs - stop watching after this long; streamed text may never settle
         */
        {
            const slot = this.newSlot("maxSettleMs", 10000);
            slot.setSlotType("Number");
        }
    }

    init () {
        super.init();
        this.setTimings([]);
        this.setVisitedNodes(new WeakSet());
    }

    // --- turning it on ---

    /**
     * @description Whether taps are timed. Static and cached, so a tap costs
     * one boolean when they are not.
     * @returns {Boolean}
     * @category Configuration
     */
    static isTiming () {
        if (this._isTiming === undefined) {
            const href = SvThrashDetector.pageHref();
            this._isTiming = href !== null && href.includes("navtiming=1");
            if (this._isTiming) {
                this.shared().start();
            }
        }
        return this._isTiming;
    }

    start () {
        SvObjectPool.setLoadMeter(this);
        console.warn("[SvNavigationTimer] timing taps (load without ?navtiming to turn it off)."
            + " SvNavigationTimer.shared().report() shows them all.");
        return this;
    }

    now () {
        return performance.now();
    }

    // --- one tap ---

    /**
     * @description Runs a tap's handler and measures it, through the paint
     * and until the content settles.
     * @param {SvTile} aTile
     * @param {Event} anEvent - the mouse-up or touch-end
     * @param {Function} handler
     * @category Timing
     */
    timeTap (aTile, anEvent, handler) {
        this.interruptCurrent();
        const timing = this.newTimingForTap(aTile, anEvent);
        this.setCurrent(timing);
        // A microtask runs when the event listener has returned, which is
        // after SvEventManager's end-of-event sync.
        queueMicrotask(() => this.onTurnEnd(timing, aTile));
        try {
            handler();
        } finally {
            timing.setHandledAt(this.now());
        }
        return this;
    }

    newTimingForTap (aTile, anEvent) {
        const node = aTile.node();
        const timing = SvTapTiming.clone();
        timing.setStartAt(this.now());
        timing.setInputAt(anEvent && Type.isNumber(anEvent.timeStamp) ? anEvent.timeStamp : timing.startAt());
        if (node) {
            timing.setTitle(String(node.title()));
            timing.setNodeType(node.svType());
            timing.setIsFirstVisit(!this.visitedNodes().has(node));
            this.visitedNodes().add(node);
        }
        return timing;
    }

    onTurnEnd (timing, aTile) {
        timing.setTurnEndAt(this.now());
        const stack = this.stackViewForTile(aTile);
        this.watchContent(timing, stack);
        requestAnimationFrame(() => {
            setTimeout(() => this.onPainted(timing, stack), 0); // a task queued in a frame runs after that frame is drawn
        });
    }

    onPainted (timing, stack) {
        timing.setPaintedAt(this.now());
        if (stack) {
            timing.setElementCount(stack.otherView().element().getElementsByTagName("*").length);
        }
    }

    stackViewForTile (aTile) {
        const column = aTile.column();
        return column ? column.stackView() : null;
    }

    // --- content that comes late ---

    /**
     * @description Notes each change to the content of the tapped tile's
     * column and those after it, until none comes for quietMs.
     * @category Settling
     */
    watchContent (timing, stack) {
        const deadline = this.now() + this.maxSettleMs();
        if (stack && this.current() === timing) {
            const observer = new MutationObserver(() => this.onContentChanged(timing, deadline));
            observer.observe(stack.element(), { childList: true, characterData: true, subtree: true });
            this.setMutationObserver(observer);
        }
        this.waitForQuiet(timing, deadline);
    }

    onContentChanged (timing, deadline) {
        if (timing.paintedAt() !== null) {
            timing.setSettledAt(this.now());
        }
        this.waitForQuiet(timing, deadline);
    }

    waitForQuiet (timing, deadline) {
        if (this.current() !== timing) {
            return;
        }
        clearTimeout(this.settleTimeoutId());
        const ms = Math.max(0, Math.min(this.quietMs(), deadline - this.now()));
        this.setSettleTimeoutId(setTimeout(() => this.finish(timing), ms));
    }

    interruptCurrent () {
        const timing = this.current();
        if (timing) {
            timing.setWasInterrupted(true);
            timing.setSettledAt(null); // the last change may have been the next tap's own
            this.finish(timing);
        }
    }

    finish (timing) {
        if (this.current() !== timing) {
            return;
        }
        clearTimeout(this.settleTimeoutId());
        if (this.mutationObserver()) {
            this.mutationObserver().disconnect();
            this.setMutationObserver(null);
        }
        this.countRequests(timing);
        this.setCurrent(null);
        this.timings().push(timing);
        console.log("[SvNavigationTimer] " + timing.description());
    }

    /**
     * @description Counts network requests begun since the tap. They are not
     * all the tap's doing: whatever else the page fetched then is included.
     * @category Settling
     */
    countRequests (timing) {
        const entries = performance.getEntriesByType("resource").filter(e => e.startTime >= timing.startAt());
        timing.setRequestCount(entries.length);
        timing.setSlowestRequestMs(entries.reduce((max, e) => Math.max(max, e.duration), 0));
    }

    // --- loading (SvObjectPool's load meter) ---

    /**
     * @description Runs a load and adds its time to the current tap. Loads
     * nest (an object loads the objects it refers to), so only the outermost
     * is timed. A load after the tap's own turn is not the tap's wait.
     * @param {Function} fn
     * @returns {*} fn's result
     * @category Loading
     */
    measureLoad (fn) {
        const timing = this.current();
        if (timing === null || timing.turnEndAt() !== null || this.loadDepth() > 0) {
            return fn();
        }
        const start = this.now();
        this.setLoadDepth(1);
        try {
            return fn();
        } finally {
            this.setLoadDepth(0);
            timing.addLoad(this.now() - start);
        }
    }

    // --- reporting ---

    reset () {
        this.setTimings([]);
        return this;
    }

    /**
     * @description Every tap so far, slowest first: as a console table, and
     * returned as tab-separated text.
     * @returns {String}
     * @category Reporting
     */
    report () {
        const rows = this.timings().map(t => t.asRow()).sort((a, b) => b.tapToPaint - a.tapToPaint);
        if (rows.length === 0) {
            return "no taps timed yet";
        }
        console.table(rows);
        const names = Object.keys(rows[0]);
        return [names].concat(rows.map(r => names.map(n => String(r[n])))).map(line => line.join("\t")).join("\n");
    }

}.initThisClass());
