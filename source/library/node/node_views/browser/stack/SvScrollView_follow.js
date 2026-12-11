"use strict";

/**
 * @module library.node.node_views.browser.stack
 */

/**
 * @class SvScrollView_follow
 * @extends SvScrollView
 * @classdesc Following a reveal: content that appears piece by piece (a
 * response shown as far as it has been spoken) asks to keep its newest piece
 * in view. While the reader is following (SvScrollView.isFollowing), the view
 * glides just enough to show that piece above the continue strip, never so
 * far that the piece's top leaves the viewport, and never past the natural
 * end of the content (the end's own inset already clears the strip). A
 * reader who has scrolled away is never pulled back: following is a state the
 * reader leaves with any scroll, not a guess from where the piece is. A
 * scroll gesture in progress is never fought.
 *
 * Measures once per animation frame, in a read-then-write pass, after the
 * caller's DOM writes have landed.
 */
(class SvScrollView_follow extends SvScrollView {

    initPrototypeSlots_follow () {
        /**
         * @member {Element} followedElement - The newest revealed piece to
         * keep in view at the next frame (null: none pending).
         * @category Following
         */
        {
            const slot = this.newSlot("followedElement", null);
            slot.setSlotType("Element");
            slot.setAllowsNullValue(true);
        }
    }

    /**
     * @description Asks to keep this element (the newest revealed piece of
     * the content) in view: applied at the next animation frame, so a burst
     * of reveals measures once.
     * @param {Element} element
     * @returns {SvScrollView}
     * @category Following
     */
    keepElementInView (element) {
        if (!this.isFollowing() || !this.followsReveals()) {
            return this;
        }
        const isPending = this.followedElement() !== null;
        this.setFollowedElement(element);
        if (!isPending) {
            requestAnimationFrame(() => this.followNow());
        }
        return this;
    }

    /**
     * @description The frame's pass: measure, then scroll if the reader is
     * following and the piece is not fully in view.
     * @returns {SvScrollView}
     * @category Following
     */
    followNow () {
        const element = this.followedElement();
        this.setFollowedElement(null);
        if (!element || !element.isConnected || !this.sticksToBottom() || !this.isFollowing() || this.isInUserScrollSession()) {
            return this;
        }
        const f = this.followGeometry(element);
        const target = this.followTargetFor(f);
        if (target !== null) {
            this.glideTo(target, this.followGlideMs(), f.scrollTop);
        }
        return this;
    }

    /**
     * @description Whether reveals are followed at all (a hook: false where
     * nothing should move the view by itself).
     * @returns {Boolean}
     * @category Following
     */
    followsReveals () {
        return this.followsNarration();
    }

    /**
     * @description How long a follow step's glide takes.
     * @returns {Number} ms
     * @category Following
     */
    followGlideMs () {
        return 450;
    }

    /**
     * @description One read phase: the viewport and the element's top and
     * bottom in content coordinates.
     * @param {Element} element
     * @returns {Object} { scrollTop, clientHeight, scrollHeight, top, bottom }
     * @category Following
     */
    followGeometry (element) {
        const g = this.scrollGeometry();
        const viewTop = this.element().getBoundingClientRect().top;
        const r = element.getBoundingClientRect();
        return Object.assign(g, { top: r.top - viewTop + g.scrollTop, bottom: r.bottom - viewTop + g.scrollTop, height: r.height });
    }

    /**
     * @description Where to scroll so the piece shows, or null to stay: it is
     * already in view, it has no size, or it starts below where the reader
     * is looking (they scrolled away).
     * @param {Object} f - followGeometry()
     * @returns {Number|null} the scrollTop to move to
     * @category Following
     */
    followTargetFor (f) {
        const margin = this.followMarginPx();
        const clearance = this.stripClearancePx() + margin;
        const viewBottom = f.scrollTop + f.clientHeight;
        if (f.height === 0 || f.bottom + clearance <= viewBottom) {
            return null;
        }
        const target = Math.min(f.bottom + clearance - f.clientHeight, // above the strip
            f.top - margin,                                             // its top stays in view
            f.naturalHeight - f.clientHeight);                          // never past the natural end
        return target > f.scrollTop + 0.5 ? target : null; // following only ever moves down
    }

    /**
     * @description Room kept below the followed piece.
     * @returns {Number} px
     * @category Following
     */
    followMarginPx () {
        return 24;
    }

}.initThisCategory());
