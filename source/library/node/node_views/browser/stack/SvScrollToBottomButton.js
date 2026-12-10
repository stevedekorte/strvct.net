/**
 * @module library.node.node_views.browser.stack
 */

"use strict";

/**
 * @class SvScrollToBottomButton
 * @extends SvFlexDomView
 * @classdesc The "continue reading" affordance shown when scroll content
 * extends below the viewport: a full-width gradient that dissolves the
 * content into the page background (via --sv-surface, so it follows the theme)
 * with a centered italic link — "Continue to the latest ⌄" — that
 * smooth-scrolls to the bottom. Both fade in/out together, driven by the
 * owning SvScrollView through showButton()/hideButton().
 *
 * Themeable via:
 *     --sv-surface          gradient dissolve color (page background)
 *     --sv-text-muted  link color (opaque muted gray, like placeholder text)
 */
(class SvScrollToBottomButton extends SvFlexDomView {

    /**
     * @description Initializes the prototype slots for the SvScrollToBottomButton.
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {SvDomView} labelRowView - the tappable centered link row
         * (label + chevron); the only part of the strip that takes pointer
         * events, so the gradient never blocks interaction with content.
         * @category View
         */
        {
            const slot = this.newSlot("labelRowView", null);
            slot.setSlotType("SvDomView");
        }

        /**
         * @member {SvScrollView} scrollView - Reference to the owning SvScrollView.
         * @category View
         */
        {
            const slot = this.newSlot("scrollView", null);
            slot.setSlotType("SvScrollView");
        }

        /**
         * @member {SvDomView} unseenRowView - A second label row above the link,
         * in the link's own treatment, saying what arrived off screen ("Roll
         * requested"). Hidden when there is nothing to say.
         * @category UI
         */
        {
            const slot = this.newSlot("unseenRowView", null);
            slot.setSlotType("SvDomView");
        }

        /**
         * @member {String} unseenLabel - The unseen row's text, or null.
         * @category UI
         */
        {
            const slot = this.newSlot("unseenLabel", null);
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {Boolean} showsLink - Whether the link row shows (the strip can
         * show the unseen row alone).
         * @category UI
         */
        {
            const slot = this.newSlot("showsLink", true);
            slot.setSlotType("Boolean");
        }
    }

    /**
     * @description Initializes the SvScrollToBottomButton.
     * @returns {SvScrollToBottomButton} The initialized instance.
     * @category Initialization
     */
    init () {
        super.init();

        this.turnOffUserSelect();

        // A full-width strip stuck to the bottom of the visible scroll area.
        // The strip itself never takes pointer events (it overlays ~6em of
        // content); only the label row inside it is tappable.
        this.setPosition("sticky");
        this.setBottomPx(0);
        this.setWidth("100%");
        this.setMinAndMaxHeight(104);
        this.setZIndex(100);
        this.setDisplay("flex");
        this.setFlexDirection("column");
        this.setJustifyContent("flex-end");
        this.setAlignItems("center");
        this.setPointerEvents("none");

        // Content dissolves into the page background as it approaches the
        // input — same curve as the reference mock (transparent → 94% at
        // 55% → solid). color-mix keeps it theme-correct from one token.
        this.setBackgroundImage(
            "linear-gradient(to bottom, transparent 0%, "
            + "color-mix(in srgb, var(--sv-surface) 94%, transparent) 55%, "
            + "var(--sv-surface) 100%)");

        this.setOpacity(0);
        this.setTransition("opacity 180ms ease");

        // A line above the link for what arrived off screen, in the same
        // treatment (one helper builds both rows, so they cannot drift apart).
        const unseenRow = this.newLabelRow("");
        unseenRow.setPaddingBottom("2px");
        unseenRow.setDisplay("none");
        this.setUnseenRowView(unseenRow);
        this.addSubview(unseenRow);

        const row = this.newLabelRow("Continue to the latest");
        this.setLabelRowView(row);
        this.addSubview(row);

        this.addDefaultTapGesture();

        // Start hidden
        this.hideButton();

        return this;
    }

    /**
     * @description A centered label row: italic label + the reference mock's thin
     * stemmed down-arrow (stroke follows the link color via currentColor).
     * @param {String} label - plain text
     * @returns {SvDomView}
     * @category UI
     */
    newLabelRow (label) {
        const row = SvDomView.clone();
        row.setDisplay("flex");
        row.setAlignItems("center");
        row.setCssProperty("gap", "9px");
        // muted-text treatment, OPAQUE: translucent ink composites with the
        // warm paper behind it and picks up a greenish-olive cast, so use the
        // theme's muted token (the placeholder/subtitle gray) at full opacity.
        // The rgba fallback reproduces the classic theme's previous rendering
        // (#bbb at 0.6 over near-black).
        row.setColor("var(--sv-text-dim)");
        row.setCursor("pointer");
        row.setPaddingBottom("10px");
        row.turnOffUserSelect();
        row.setInnerHtml(this.labelRowHtml(label));
        return row;
    }

    /**
     * @description A label row's markup.
     * @param {String} label - plain text (escaped here)
     * @returns {String}
     * @category UI
     */
    labelRowHtml (label) {
        return "<span style=\"font-style: italic; pointer-events: none;\">" + String(label).escapeHtml() + "</span>"
            + "<svg width=\"13\" height=\"13\" viewBox=\"0 0 13 13\" fill=\"none\" style=\"pointer-events: none;\">"
            + "<path d=\"M6.5 2 v8 M3 7 l3.5 3.5 L10 7\" stroke=\"currentColor\" stroke-width=\"1.4\""
            + " stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>";
    }

    /**
     * @description The strip's height (what it can cover at the bottom).
     * @returns {Number} px
     * @category UI
     */
    stripHeightPx () {
        return 104;
    }

    /**
     * @description Sets the unseen row's text (null hides it). Writes only when
     * it changes.
     * @param {String|null} label
     * @returns {SvScrollToBottomButton}
     * @category UI
     */
    displayUnseenLabel (label) {
        if (label === this.unseenLabel()) {
            return this;
        }
        this.setUnseenLabel(label);
        const row = this.unseenRowView();
        if (row) {
            if (label) {
                row.setInnerHtml(this.labelRowHtml(label));
            }
            row.setDisplay(label ? "flex" : "none");
        }
        this.syncRowPadding();
        return this;
    }

    /**
     * @description Shows or hides the link row (the unseen row can show alone,
     * e.g. at the bottom, where the link never shows).
     * @param {Boolean} aBool
     * @returns {SvScrollToBottomButton}
     * @category UI
     */
    displayLink (aBool) {
        if (aBool === this.showsLink()) {
            return this;
        }
        this.setShowsLink(aBool);
        if (this.labelRowView()) {
            this.labelRowView().setDisplay(aBool ? "flex" : "none");
        }
        this.syncRowPadding();
        return this;
    }

    /**
     * @description Alone in the strip, the unseen row sits where the link label
     * sits (10px from the bottom); above the link, 2px from it.
     * @returns {SvScrollToBottomButton}
     * @category UI
     */
    syncRowPadding () {
        const row = this.unseenRowView();
        if (row) {
            row.setPaddingBottom(this.showsLink() ? "2px" : "10px");
        }
        return this;
    }

    /**
     * @description Shows the strip with a fade-in.
     * @returns {SvScrollToBottomButton} The instance.
     * @category Visibility
     */
    showButton () {
        this.setOpacity(1);
        this.labelRowView().setPointerEvents("auto");
        this.unseenRowView().setPointerEvents("auto");
        return this;
    }

    /**
     * @description Hides the strip with a fade-out.
     * @returns {SvScrollToBottomButton} The instance.
     * @category Visibility
     */
    hideButton () {
        this.setOpacity(0);
        this.labelRowView().setPointerEvents("none");
        if (this.unseenRowView()) {
            this.unseenRowView().setPointerEvents("none");
        }
        return this;
    }

    /**
     * @description Returns whether the button is currently visible.
     * @returns {Boolean} True if visible.
     * @category Visibility
     */
    isButtonVisible () {
        return Number(this.opacity()) > 0; // opacity() is the inline CSS string ("0"), never the number 0
    }

    /**
     * @description Handles tap complete — scrolls parent SvScrollView to bottom.
     * @param {Object} aGesture - The gesture object.
     * @returns {Boolean} False to prevent default behavior.
     * @category Event Handling
     */
    onTapComplete (aGesture) {
        const sv = this.scrollView();
        if (sv) {
            const event = aGesture && aGesture.beginEvent ? aGesture.beginEvent() : null;
            const onUnseen = event && event.target && this.unseenRowView().element().contains(event.target);
            if (onUnseen) {
                sv.revealFirstUnseen();
            } else {
                sv.scrollToBottomSmooth();
            }
        }
        return false;
    }

}.initThisClass());
