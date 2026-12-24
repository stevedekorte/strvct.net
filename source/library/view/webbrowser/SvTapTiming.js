/**
 * @module library.view.webbrowser
 */

"use strict";

/**
 * @class SvTapTiming
 * @extends ProtoClass
 * @classdesc Where the time of one tap on a tile went. Made by
 * SvNavigationTimer, which has the overview.
 *
 * The moments, in order (performance.now() times):
 *   inputAt    the browser received the mouse-up or touch-end
 *   startAt    our handler began (later than inputAt when the page was busy)
 *   handledAt  the handler returned: the next column's views are made
 *   turnEndAt  the event turn ended: the scheduled view syncs have run
 *   paintedAt  the first frame after that was drawn
 *   settledAt  the last change to the columns' content, if any came after
 *              the paint (content that arrived late, from the cloud or a timer)
 */
(class SvTapTiming extends ProtoClass {

    initPrototypeSlots () {
        ["inputAt", "startAt", "handledAt", "turnEndAt", "paintedAt", "settledAt"].forEach(name => {
            const slot = this.newSlot(name, null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        });
        ["loadMs", "loadCount", "elementCount", "requestCount", "slowestRequestMs"].forEach(name => {
            const slot = this.newSlot(name, 0);
            slot.setSlotType("Number");
        });
        {
            const slot = this.newSlot("title", "");
            slot.setSlotType("String");
        }
        {
            const slot = this.newSlot("nodeType", "");
            slot.setSlotType("String");
        }
        /**
         * @member {Boolean} isFirstVisit - this node had not been tapped since the page loaded
         */
        {
            const slot = this.newSlot("isFirstVisit", true);
            slot.setSlotType("Boolean");
        }
        /**
         * @member {Boolean} wasInterrupted - another tap came before the content settled
         */
        {
            const slot = this.newSlot("wasInterrupted", false);
            slot.setSlotType("Boolean");
        }
    }

    /**
     * @description Adds one stretch of materializing stored objects.
     * @param {Number} ms
     * @category Recording
     */
    addLoad (ms) {
        this.setLoadMs(this.loadMs() + ms);
        this.setLoadCount(this.loadCount() + 1);
        return this;
    }

    msBetween (from, to) {
        return from === null || to === null ? null : Math.round((to - from) * 10) / 10;
    }

    /**
     * @description The timing as rounded milliseconds. `tapToPaint` is what
     * the user waits with nothing on screen; the parts below it add up to it:
     * busy + handler + sync + draw. `loading` is inside handler and sync, not
     * beside them.
     * @returns {Object}
     * @category Reporting
     */
    asRow () {
        return {
            node: this.nodeType() + " '" + this.title() + "'",
            first: this.isFirstVisit(),
            tapToPaint: this.msBetween(this.inputAt(), this.paintedAt()),
            busy: this.msBetween(this.inputAt(), this.startAt()),
            handler: this.msBetween(this.startAt(), this.handledAt()),
            sync: this.msBetween(this.handledAt(), this.turnEndAt()),
            draw: this.msBetween(this.turnEndAt(), this.paintedAt()),
            loading: this.msBetween(0, this.loadMs()),
            loads: this.loadCount(),
            elements: this.elementCount(),
            tapToSettled: this.msBetween(this.inputAt(), this.settledAt()),
            requests: this.requestCount(),
            slowestRequest: this.msBetween(0, this.slowestRequestMs()),
            interrupted: this.wasInterrupted()
        };
    }

    /**
     * @description One line for the console.
     * @returns {String}
     * @category Reporting
     */
    description () {
        const r = this.asRow();
        const ms = (v) => v === null ? "?" : v + "ms";
        const late = r.tapToSettled === null ? "" : "; content still changing until " + ms(r.tapToSettled);
        const requests = r.requests === 0 ? "" : "; " + r.requests + " requests, slowest " + ms(r.slowestRequest);
        return "tap to paint " + ms(r.tapToPaint) + " " + r.node + (r.first ? " (first visit)" : "")
            + ": busy " + ms(r.busy) + ", handler " + ms(r.handler) + ", sync " + ms(r.sync) + ", draw " + ms(r.draw)
            + "; loading objects " + ms(r.loading) + " of that (" + r.loads + " loads)"
            + "; " + r.elements + " elements" + late + requests + (r.interrupted ? "; interrupted by the next tap" : "");
    }

}.initThisClass());
