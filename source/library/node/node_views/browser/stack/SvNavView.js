"use strict";

/** * @module library.node.node_views.browser.stack
 */

/** * @class SvNavView
 * @extends SvNodeView
 * @classdesc SvNavView is a component for navigation in a stack-based layout. It includes header, footer, and scrollable content areas.
 *
 *
 * Notes: SvNavView instances have their width set in several ways:
 *
 * 1. In applyLayerAnswer(): the one writer of a vertical column's width, from the answer a compaction pass gave it
 * 2. In targetWidth(): Calculates desired width starting from 400px, using the node's minimum tile width as a reference
 * 3. Through gesture handling: The onRightEdgePanMove() method allows users to resize by dragging the right edge
 * 4. Via SvStackView width management: The parent SvStackView can compact and expand NavViews based on available space
 * 5. The width can also be adapted using setWidth("-webkit-fill-available") when a SvNavView needs to fill remaining space


 */

(class SvNavView extends SvNodeView {

    initPrototypeSlots () {
        /**
         * @member {SvStackView} stackView - pointer to parent SvStackView
         * @category Layout
         */
        {
            const slot = this.newSlot("stackView", null);
            slot.setSlotType("SvStackView");
        }

        /**
         * @member {Object} layerAnswer - the answer the last compaction pass
         * gave this column (SvLayerAllocation), or null before its first pass
         * @category Layout
         */
        {
            const slot = this.newSlot("layerAnswer", null);
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {SvDomView} headerView - A subview placed in top of SvNavView, set to display:none if no node.headerNode(), contains a SvTile?
         * @category Layout
         */
        {
            const slot = this.newSlot("headerView", null);
            slot.setSlotType("SvDomView");
        }

        /**
         * @member {SvScrollView} scrollView - A subview which is a scrollView, fills the SvNavView (between headerView and footerView), and contains SvTilesView which may be larger.
         * @category Layout
         */
        {
            const slot = this.newSlot("scrollView", null);
            slot.setSlotType("SvScrollView");
        }

        /**
         * @member {SvDomView} footerView - A subview laced in bottom of SvNavView, set to display:none if no node.footerNode().
         * @category Layout
         */
        {
            const slot = this.newSlot("footerView", null);
            slot.setSlotType("SvDomView");
        }

        /**
         * @member {SvTilesView} tilesView - Is inside scrollView, contains the tiles that are displayed in the SvNavView
         * @category Layout
         */
        {
            const slot = this.newSlot("tilesView", null);
            slot.setSlotType("SvTilesView");
        }

        /**
         * @member {SvEdgeHandleView} headerHandleView - edge pill on the
         * boundary between the header region and the scroll area; active only
         * when the node's headerNode() conforms to SvCollapsibleRegionProtocol
         * @category Layout
         */
        {
            const slot = this.newSlot("headerHandleView", null);
            slot.setSlotType("SvEdgeHandleView");
        }

        /**
         * @member {SvEdgeHandleView} footerHandleView - edge pill on the
         * boundary between the scroll area and the footer region; active only
         * when the node's footerNode() conforms to SvCollapsibleRegionProtocol
         * @category Layout
         */
        {
            const slot = this.newSlot("footerHandleView", null);
            slot.setSlotType("SvEdgeHandleView");
        }

        /**
         * @member {SvEdgeHandleView} companionHandleView - edge pill on this
         * column's right edge, shown only while this is the deepest column
         * and the adjacent companion is COLLAPSED. The collapsed companion is
         * zero-width (completely unseen — no gutter, no bar over the
         * theatre's dark field), so its pill must anchor in the column beside
         * it, exactly like the header/footer pills overlay the scroll area.
         * While docked, the companion's own inset pill takes over.
         * @category Layout
         */
        {
            const slot = this.newSlot("companionHandleView", null);
            slot.setSlotType("SvEdgeHandleView");
        }

        /**
         * @member {Boolean} isCollapsed - Whether the SvNavView is collapsed
         * @category State
         */
        {
            const slot = this.newSlot("isCollapsed", false);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {Boolean} animatesCollapse - Whether the SvNavView should animate when collapsing or uncollapsing
         * @category Animation
         */
        {
            const slot = this.newSlot("animatesCollapse", true);
            slot.setSlotType("Boolean");
        }

        /**
         * @member {String} beforeEdgePanBorderBottom - The border style before a bottom edge pan gesture
         * @private
         * @category State
         */
        {
            const slot = this.newSlot("beforeEdgePanBorderBottom", null);
            slot.setSlotType("String");
        }

        /**
         * @member {String} beforeEdgePanBorderRight - The border style before a right edge pan gesture -
         * @private
         * @category State
         */
        {
            const slot = this.newSlot("beforeEdgePanBorderRight", null);
            slot.setSlotType("String");
        }

        /**
         * @member {SvDomView} clickToAddView - A view that is displayed when the SvNavView is empty and the user clicks to add an item. Only a subview when the SvNavView is empty.
         * @private
         * @category State
         */
        {
            const slot = this.newSlot("clickToAddView", null);
            slot.setSlotType("SvDomView");
        }
    }

    /**
     * @description Calculates the target width for the SvNavView
     * @returns {number} The calculated target width
     * @category Layout
     */
    /**
     * @description The width available to this nav view's stack chain — the
     * root stack's container width (so embedded browsers size to their
     * container, not the window). Falls back to the window width when the
     * view isn't laid out yet.
     * @returns {number} The available width in px.
     * @category Layout
     */
    availableNavWidth () {
        const stackView = this.stackView();
        if (stackView) {
            const w = stackView.topViewWidth();
            if (w > 0) {
                return w;
            }
        }
        return SvWebBrowserWindow.shared().width();
    }

    /**
     * @description The width, in px, of a column whose node asks for none.
     * @returns {number}
     * @category Layout
     */
    defaultTargetWidth () {
        return 270;
    }

    /**
     * @description The CSS minimum width of a column that takes all the room
     * it has (see writeWidthForRule).
     * @returns {string}
     * @category Layout
     */
    fullWidthMinWidth () {
        return "17em";
    }

    /**
     * @description The width this column asks for, before the cap at the
     * room it has: the larger of the default and its node's hint, plus the
     * thumbnail allowance. Reads the model only (no width). Not a number
     * when there is no node or no usable hint; the cap treats that as no
     * answer and gives the default.
     * @returns {number}
     * @category Layout
     */
    uncappedTargetWidth () {
        const node = this.node();
        if (!node) {
            return NaN;
        }
        return Math.max(this.defaultTargetWidth(), node.nodeMinTileWidth()) + this.thumbnailWidthAllowance();
    }

    /**
     * @description The column's target width: what it asks for, capped at
     * the available width less one pixel. (SvLayerAllocation.cappedTargetOf
     * is the same rule for a whole chain.)
     * @returns {number}
     * @category Layout
     */
    targetWidth () {
        const w = Math.min(this.uncappedTargetWidth(), this.availableNavWidth() - 1);
        return w ? w : this.defaultTargetWidth();
    }

    /**
     * @description The yield floor this column's node declares
     * (nodeMinTileWidthWhenYielding), or null.
     * @returns {number|null}
     * @category Layout
     */
    yieldFloorHint () {
        const node = this.node();
        const v = (node && node.nodeMinTileWidthWhenYielding) ? node.nodeMinTileWidthWhenYielding() : null;
        return v === undefined ? null : v;
    }

    /**
     * @description The width this column claims when a companion's focused
     * node asks for width (its hint). A node may declare a yield floor —
     * nodeMinTileWidthWhenYielding() — smaller than its comfortable
     * nodeMinTileWidth claim (e.g. a narration column that likes 900 but
     * reads fine at 600); the companion hint may then compress this column
     * to that floor, never below. Without the declaration this equals
     * targetWidth(): undeclared columns concede nothing.
     * @returns {number}
     * @category Layout
     */
    yieldTargetWidth () {
        const yieldMin = this.yieldFloorHint();
        if (typeof yieldMin !== "number" || yieldMin <= 0) {
            return this.targetWidth();
        }
        const w = Math.max(this.defaultTargetWidth(), yieldMin) + this.thumbnailWidthAllowance();
        return Math.min(w, this.targetWidth());
    }

    /**
     * @description Extra column width for a leading thumbnail frame when this
     * column's tiles reserve one (frame width + its trailing gap). Checks the
     * first subnode only — columns are effectively homogeneous. Returns 0
     * when no thumbnail.
     *
     * Asking must not load the list: subnodes() on a lazily stored list
     * loads it, and a width question is no reason to (a Bestiary can hold
     * hundreds of sheets). While the list is pending there is no allowance;
     * once it has loaded in the ordinary way, the node's update syncs this
     * column and the first row is read then. Nothing is remembered between
     * calls, so a column bound to a new node never keeps the last one's.
     * @returns {number}
     * @category Layout
     */
    thumbnailWidthAllowance () {
        const node = this.node();
        if (!node || node.slotIsPendingMaterialization("subnodes")) {
            return 0;
        }
        const first = node.subnodes().first();
        const expects = (first && first.nodeExpectsThumbnail) ? first.nodeExpectsThumbnail() : false;
        return expects ? 72 : 0; // 50px frame + 22px gap (see SvTitledTile)
    }

    /**
     * @description Calculates the target height for the SvNavView
     * @returns {number} The calculated target height
     * @category Layout
     */
    targetHeight () {
        if (this.node()) {
            const h = this.node().nodeMinTileHeight();
            if (h) {
                return h;
            }
        }
        return 64;
    }

    /**
     * @description Initializes the SvNavView
     * @returns {SvNavView} The initialized SvNavView instance
     * @category Initialization
     */
    init () {
        super.init();
        this.setDisplay("flex");
        this.setPosition("relative");
        this.setFlexDirection("column");
        this.setFlexGrow(1);
        this.setOverflow("hidden");
        this.setUserSelect("none");
        this.setTransition("opacity 0.5s ease-in-out, flex-basis 0s");

        const borderStyle = "1px solid var(--sv-hairline)";

        {
            const v = SvTileContainer.clone();
            v.setBorderBottom(borderStyle);
            v.setBackgroundColor(this.headerFilmBackground());
            // hug content: never grow into the scroll area's free space
            // (otherwise an empty conversation renders a huge header/footer)
            v.setFlexGrow(0);
            v.setFlexShrink(0);
            this.setHeaderView(v);
            this.addSubview(v);
        }

        this.setScrollView(SvStackScrollView.clone());
        this.addSubview(this.scrollView());

        {
            const v = SvTileContainer.clone();
            v.setBorderTop(borderStyle);
            // Transparent like every other leaf, so the footer (chat input)
            // inherits whatever surface encloses the column — a realm's panel,
            // the page. It used to paint the page ground because the theatre
            // darkened the WHOLE column; the theatre now darkens only the
            // header and scroll area (applyHeaderRegionExpanded), so nothing
            // sits behind the input but the enclosing surface.
            v.setFlexGrow(0);
            v.setFlexShrink(0);
            this.setFooterView(v);
            this.addSubview(v);
        }

        this.setTilesView(SvTilesView.clone());
        this.scrollView().addSubview(this.tilesView());

        // Collapsible-region edge handles (see SvEdgeHandleView). Appended
        // after the footer, so flex `order` — not DOM order — places every
        // column child; that is also what lets the header handle move to the
        // very top of the column in theatre mode without re-inserting nodes.
        {
            const handle = SvEdgeHandleView.clone();
            handle.configureHorizontal("below"); // overlays the scroll top
            handle.setShowsGradient(true); // narration dissolves under the strip
            this.setHeaderHandleView(handle);
            this.addSubview(handle);
        }
        {
            const handle = SvEdgeHandleView.clone();
            handle.configureHorizontal("above"); // overlays the scroll bottom
            this.setFooterHandleView(handle);
            this.addSubview(handle);
        }
        {
            const handle = SvEdgeHandleView.clone();
            handle.configureVerticalOverlay("right"); // overlays the column's right edge
            this.setCompanionHandleView(handle);
            this.addSubview(handle);
        }
        this.headerView().setOrder(1);
        this.headerHandleView().setOrder(2);
        this.scrollView().setOrder(3);
        this.footerHandleView().setOrder(4);
        this.footerView().setOrder(5);

        // In a column flex container the default min-height:auto stops the
        // scroll area shrinking below its content; the collapsible regions
        // need it to yield (down to zero in theatre mode).
        this.scrollView().setMinHeight("0px");

        // Prototype-parity motion (Plans/Edge Handles § Animations, revised
        // 2026-08-12: feel beats the strict no-layout-transition rule for
        // these rare, user-initiated ~400ms toggles): region toggles ANIMATE
        // their layout share — flex-grow for the theatre, max-height for the
        // footer — with content fades layered on. The no-MEASUREMENT rule
        // still holds absolutely: transitions relayout, nothing ever reads.
        {
            const curve = "cubic-bezier(.2,.8,.2,1)";
            this.headerView().setTransition("flex-grow 0.42s " + curve);
            this.scrollView().setTransition("flex-grow 0.42s " + curve);
            this.scrollView().setFlexBasis("0px"); // so grow interpolates proportions
            this.footerView().setTransition("max-height 0.34s " + curve + ", opacity 0.26s ease-out");
        }

        this.addGestureRecognizer(SvRightEdgePanGestureRecognizer.clone()); // for adjusting width
        this.addGestureRecognizer(SvBottomEdgePanGestureRecognizer.clone()); // for adjusting height

        this.setupClickToAddViewIfNeeded();

        // Accessibility: each nav column is a region with its own content
        this.setAriaRole("region");
        this.setAttribute(SvSelectionBoundary.attributeName(), ""); // a text selection stays inside it (tiles inside are boundaries too)

        return this;
    }

    /**
     * @description Sets up the click to add view if it is not already set
     * @category Layout
     */
    setupClickToAddViewIfNeeded () {
        if (this.clickToAddView()) {
            return;
        }

        // - create a absolute positioned view that stays centered vertically and horizontally in the SvNavView
        //  - it should contain the text "click to add item" and have no borders or decorations
        // - it should have a transparent background

        const view = SvDomView.clone();

        view.setPosition("absolute");
        view.setTop("50%");
        view.setLeft("50%");
        view.setTransform("translate(-50%, -50%)");
        view.setBackgroundColor("transparent");
        view.setBorder("none");
        view.setPadding("0");

        view.setInnerText("add item");
        view.setFontSize("inherit");
        view.setColor("rgba(255, 255, 255, 0.3)");
        view.setFontFamily("inherit");
        view.setFontWeight("normal");
        view.setTextAlign("center");
        view.setLineHeight("1.5");
        view.setWidth("fit-content");
        view.setHeight("fit-content");
        //view.setFontStyle("italic");

        // make sure all events pass through to the SvNavView
        view.setPointerEvents("none");

        this.setClickToAddView(view);
    }

    /**
     * @description Checks if the SvNavView is vertical
     * @returns {boolean|null} True if vertical, false if horizontal, null if stackView is not set
     * @category Layout
     */
    isVertical () {
        const sv = this.stackView();
        if (!sv) {
            return null;
        }
        return sv.direction() === "right";
    }

    /**
     * @description Synchronizes the orientation of the SvNavView
     * @returns {SvNavView} The SvNavView instance
     * @category Layout
     */
    syncOrientation () {
        if (this.isVertical()) {
            this.makeOrientationRight();
        } else {
            this.makeOrientationDown();
        }
        this.tilesView().syncOrientation(); // the list follows its column (it may have synced before it had a stack)
        // Orientation stamping writes generic values over the collapsible-
        // region layout (SvStackScrollView.makeVertical sets flexGrow 1
        // unconditionally), and it has many callers — stack compaction among
        // them — so the region pass always rides along to restore the
        // theatre swap. Idempotent; same-value writes restart nothing.
        this.syncCollapsibleRegions();
        return this;
    }

    /**
     * @description Gets the border color for the SvNavView
     * @returns {string} The border color
     * @category Styling
     */
    borderColor () {
        return "rgba(255, 255, 255, 0.3)";
    }

    /**
     * @description Checks if the SvNavView should have a border
     * @returns {boolean} True if the SvNavView should have a border, false otherwise
     * @category Styling
     */
    hasBorder () {
        const node = this.node();
        if (node) {
            const hint = node.nodeNavBorderHint();
            if (Type.isBoolean(hint)) {
                return hint;
            }
        }
        return true;
    }

    /**
     * @description Gets the border style for the SvNavView
     * @returns {string|null} The border style or null if no border
     * @category Styling
     */
    borderStyle () {
        if (this.hasBorder()) {
            return "0px solid " + this.borderColor() + " inset";
        }
        return null;
    }

    /**
     * @description The node whose subnodes this column shows (SvViewableNode.nodePresentedNode).
     * @param {SvNode} aNode
     * @returns {SvNode}
     * @category Node Management
     */
    presentedNodeFor (aNode) {
        return (aNode && aNode.nodePresentedNode) ? (aNode.nodePresentedNode() || aNode) : aNode;
    }

    /**
     * @description Keeps the tiles on the node's presented node when that
     * changes: a node may present another only some of the time (a roster of
     * one presents its member).
     * @returns {SvNavView}
     * @category Node Management
     */
    syncPresentedNode () {
        const presented = this.presentedNodeFor(this.node());
        if (presented && this.tilesView().node() !== presented) {
            this.tilesView().setNode(presented);
        }
        return this;
    }

    shouldCurrentlyFillAvailble () {
        const node = this.presentedNodeFor(this.node());
        if (node) {
            // an inline document (Plans/Inline Navigation) takes the room it
            // is given: its sections flow into as many columns as fit
            return ((node.nodeFillsRemainingWidth() || this.fillsWhenShown()) && this.isLastNavView());
        }
        return false;
    }

    /**
     * @description Whether this column takes the width that is left for as
     * long as it is shown, with columns after it or not: an inline document
     * (Plans/Compaction Coordinator, part D) or a wrapping grid, whose
     * content flows into whatever width it is given. It is hidden like any other
     * column. Reads the model only.
     * @returns {Boolean}
     * @category Layout
     */
    fillsWhenShown () {
        const node = this.presentedNodeFor(this.node());
        return !!node && ["inline", "grid"].includes(node.nodeChildrenLayout()); // every viewable node answers (SvViewableNode)
    }

    /**
     * @description Sets the orientation of the SvNavView to right (vertical)
     * @category Layout
     */
    makeOrientationRight () { // nav view is on left, other view is on right
        this.setFlexDirection("column");
        this.applyLayerAnswer(); // the column's width and right border are written in one place

        this.setMinAndMaxHeight("100%");

        this.setBorderBottom(null);

        this.scrollView().setIsVertical(true);

        if (this.headerView()) {
            const v = this.headerView();
            v.setWidth("100%");
            if (this._appliedHeaderRegionExpanded !== true) {
                // theatre mode owns the header's height (flex 1 1 0); see
                // applyHeaderRegionExpanded — fit-content would zero the
                // region's 100%-height tile
                v.setHeight("fit-content");
            }
        }

        if (this.footerView()) {
            const v = this.footerView();
            v.setWidth("100%");
            v.setHeight("fit-content");
        }
    }

    /**
     * @description Sets the orientation of the SvNavView to down (horizontal)
     * @category Layout
     */
    makeOrientationDown () {
        this.setFlexDirection("row");
        this.setFlexGrow(0);
        this.setFlexShrink(0);

        this.setMinAndMaxWidth("100%");
        // A horizontal row's height follows the same node hint its TILES do
        // (SvTile.makeOrientationDown reads nodeMinTileHeight off this node),
        // so a node that wants a shorter row — a tab bar sized to match the
        // breadcrumbs above it — sets ONE hint and both agree. Falls back to
        // the historical 5em when the node carries no hint.
        const hintedHeight = this.node() ? (this.node().nodeMinTileHeight() || 0) : 0;
        this.setMinAndMaxHeight(hintedHeight > 0 ? hintedHeight : "5em");

        if (this.node()) {
            if (this.node().nodeFillsRemainingWidth()) {
                // this.setMinAndMaxHeight("100%")
            }
        }

        this.setBorderRight(null);
        // Only show border when not on mobile
        if (!SvWebBrowserWindow.shared().isOnMobile()) {
            this.setBorderBottom("1px solid var(--sv-hairline)");
        } else {
            this.setBorderBottom(null);
        }

        this.scrollView().setIsVertical(false);

        if (this.headerView()) {
            const v = this.headerView();
            v.setWidth("fit-content");
            v.setHeight("100%");
        }

        if (this.footerView()) {
            const v = this.footerView();
            v.setWidth("fit-content");
            v.setHeight("100%");
        }
    }

    /**
     * @description Draws the hairline at this column's right edge only when
     * something sits right of it to divide it from, and not on mobile. One
     * rule per divider: a column that ends its row leaves the edge to
     * whatever encloses the row (the window's edge, or the next anchored
     * pane's left border, which would otherwise make a 2px line).
     * @param {Object} answer - the column's layer answer
     * @returns {SvNavView}
     * @category Styling
     */
    syncRightBorder (answer) {
        const draws = !SvWebBrowserWindow.shared().isOnMobile() && this.hasRightNeighbor(answer);
        this.setBorderRight(draws ? "1px solid var(--sv-hairline)" : null);
        return this;
    }

    /**
     * @description Whether anything sits right of this column. The deepest
     * column touching a companion (adjacentCompanionView, at any navigation
     * depth) has one only while the companion is expanded: a closed region
     * draws no hairline, so the user sees only the pill. Otherwise a column
     * has one unless its answer says it ends the row.
     * @param {Object} answer - the column's layer answer
     * @returns {Boolean}
     * @category Styling
     */
    hasRightNeighbor (answer) {
        const companion = this.adjacentCompanionView();
        if (companion) {
            return !(companion.isExpanded && !companion.isExpanded());
        }
        return !answer.endsTheRow;
    }

    /**
     * @description Sets the node for the SvNavView
     * @param {Object} aNode - The node to set
     * @returns {SvNavView} The SvNavView instance
     * @category Node Management
     */
    setNode (aNode) {
        super.setNode(aNode);
        this.tilesView().setNode(this.presentedNodeFor(aNode)); // the node may present another in its place

        if (aNode.headerNode) {
            this.headerView().setNode(aNode.headerNode());
        }

        if (aNode.footerNode) {
            this.footerView().setNode(aNode.footerNode());
        }

        // Force layout recalculation on mobile when node changes
        if (SvWebBrowserWindow.shared().isOnMobile()) {
            this.scheduleSyncToNode();
        }

        return this;
    }

    /**
     * @description Checks if this SvNavView is the last one in the stack
     * @returns {boolean} True if this is the last SvNavView, false otherwise
     * @category Layout
     */
    isLastNavView () {
        return Type.isNullOrUndefined(this.stackView().nextStackView());
    }

    /**
     * @description Synchronizes the SvNavView with its node
     * @returns {SvNavView} The SvNavView instance
     * @category Node Management
     */
    syncFromNode () {
        this.syncOrientation();
        this.applyStyles();

        if (this.isVertical()) {
            const w = this.node().nodeMinTileWidth();
            if (w && !Type.isNullOrUndefined(w)) {
                this.setMinAndMaxHeight("100%");
            }
        } else {
            const h = this.node().nodeMinTileHeight();
            if (h && !Type.isNullOrUndefined(h)) {
                this.setMinAndMaxWidth("100%");
                this.setMinAndMaxHeight(h);
            }
        }

        this.syncPresentedNode();
        this.syncHeaderFooterBindings();
        this.headerView().syncFromNode();
        this.footerView().syncFromNode();
        this.syncCollapsibleRegions();
        this.syncClickToAddView();
        this.syncContentMaxWidth();
        this.syncScrollbarVisibility();

        // Accessibility: label the region from its node
        if (this.node()) {
            this.setAriaLabel(this.ariaLabel());
        }

        //console.log(this.svTypeId(), " syncFromNode done");
        return this;
    }

    /**
     * @description Re-resolves the node's headerNode()/footerNode() and
     * rebinds the header/footer views when they changed. The bindings were
     * previously made only in setNode(), so a node that SWAPS its header
     * mid-life (e.g. a chat swapping its status band for a "Recover from Errors" action) left the
     * view showing the old node forever — the model swapped back after a
     * successful recovery but the button stayed on screen. Mirrors
     * headerRegion()/footerRegion(), which already re-resolve per sync for
     * the edge handles. Idempotent: setNode is called only on change.
     * @returns {SvNavView}
     * @category Node Management
     */
    syncHeaderFooterBindings () {
        const node = this.node();
        if (!node) {
            return this;
        }
        // headerView/footerView default to null and are guarded everywhere else in
        // this class; this method must do the same.
        const header = this.headerView();
        if (header && node.headerNode && header.node() !== node.headerNode()) {
            header.setNode(node.headerNode());
        }
        const footer = this.footerView();
        if (footer && node.footerNode && footer.node() !== node.footerNode()) {
            footer.setNode(node.footerNode());
        }
        return this;
    }

    // --- collapsible regions (SvCollapsibleRegionProtocol edge handles) ---

    /**
     * @description The node's headerNode() when it can drive an edge handle,
     * else null. The header node is swappable (e.g. a recovery button can
     * take the band's place), so this re-resolves on every sync.
     * @returns {Object|null}
     * @category Collapsible Regions
     */
    headerRegion () {
        const node = this.node();
        const header = (node && node.headerNode) ? node.headerNode() : null;
        return (header && this.headerHandleView().regionIsUsable(header)) ? header : null;
    }

    footerRegion () {
        const node = this.node();
        const footer = (node && node.footerNode) ? node.footerNode() : null;
        return (footer && this.footerHandleView().regionIsUsable(footer)) ? footer : null;
    }

    /**
     * @description Wires the edge handles to the current header/footer
     * regions and applies each region's expanded state to the column's flex
     * layout. Idempotent — guarded per region so repeated syncs never restart
     * a fade or re-commit a layout.
     * @returns {SvNavView}
     * @category Collapsible Regions
     */
    syncCollapsibleRegions () {
        const headerRegion = this.headerRegion();
        this.headerHandleView().setRegion(headerRegion);
        this.headerHandleView().syncToRegion();
        this.applyHeaderRegionExpanded(headerRegion ? headerRegion.isExpanded() === true : false);

        const footerRegion = this.footerRegion();
        this.footerHandleView().setRegion(footerRegion);
        this.footerHandleView().syncToRegion();
        this.applyFooterRegionExpanded(footerRegion ? footerRegion.isExpanded() !== false : true);

        this.syncCompanionHandle();
        return this;
    }

    /**
     * @description The companion whose boundary this column's right edge
     * touches: only when this is the deepest column (its own detail has no
     * child content), the NEAREST enclosing companion up the stack chain —
     * intermediate details hold only the descending chain, so nothing else
     * sits between. Null otherwise.
     * @returns {SvCompanionView|null}
     * @category Collapsible Regions
     */
    adjacentCompanionView () {
        const stack = this.stackView();
        if (!stack) {
            return null;
        }
        const detail = stack.detailView ? stack.detailView() : null;
        if (!detail || (detail.hasStackContent && detail.hasStackContent())) {
            return null; // deeper columns sit between us and any companion
        }
        let s = stack;
        while (s) {
            const d = s.detailView ? s.detailView() : null;
            const companion = (d && d.companionView) ? d.companionView() : null;
            if (companion) {
                return companion;
            }
            s = s.previousStackView ? s.previousStackView() : null;
        }
        return null;
    }

    /**
     * @description Shows this column's right-edge pill while the adjacent
     * companion is collapsed (zero-width, so the pill cannot anchor inside
     * it); the companion's own inset pill takes over while docked.
     * @returns {SvNavView}
     * @category Collapsible Regions
     */
    syncCompanionHandle () {
        const handle = this.companionHandleView();
        const companion = this.adjacentCompanionView();
        const collapsed = !!(companion && companion.mode && companion.mode() === "tab");
        handle.setRegion(collapsed ? companion : null);
        handle.syncToRegion();
        return this;
    }

    /**
     * @description The header's resting look: a faint film over whatever
     * surface encloses the column, so it reads as chrome without owning a
     * color of its own.
     * @returns {String}
     * @category Theme
     */
    headerFilmBackground () {
        return "rgba(255, 255, 255, 0.03)";
    }

    /**
     * @description Paints the header and scroll area in a named surface while
     * a region is expanded, or restores their resting looks when the name is
     * null. Never the footer (see init).
     * @param {String|null} surfaceName
     * @returns {SvNavView}
     * @category Theme
     */
    paintExpandedRegionSurface (surfaceName) {
        if (surfaceName) {
            const surface = this.backgroundValueForSurfaceName(surfaceName);
            this.headerView().setBackgroundColor(surface);
            this.scrollView().setBackgroundColor(surface);
        } else {
            this.headerView().setBackgroundColor(this.headerFilmBackground());
            this.scrollView().setBackgroundColor("transparent");
        }
        return this;
    }

    /**
     * @description Theatre-mode flex swap: expanded, the header region takes
     * the space remaining in the column (flex 1 1 0, sliding via the grow
     * transition) and the scroll area collapses to zero — never a fixed
     * height, never a measurement, so nothing can be pushed off-screen. The
     * header handle order-swaps to the very top of the column and all pills
     * invert for the dark field.
     *
     * RE-APPLIED IN FULL ON EVERY SYNC, deliberately unguarded: orientation
     * sync re-stamps generic values over these (SvStackScrollView.makeVertical
     * sets flexGrow 1 unconditionally), so a change-guard here left the
     * column half-stomped after any mid-theatre sync — the narration split
     * 50/50 under the open band. Same-value style writes are free and do not
     * restart transitions.
     * @param {Boolean} expanded
     * @returns {SvNavView}
     * @category Collapsible Regions
     */
    applyHeaderRegionExpanded (expanded) {
        this._appliedHeaderRegionExpanded = expanded; // consulted by makeOrientationRight

        const header = this.headerView();
        const scroll = this.scrollView();
        const region = this.headerRegion();
        const hasRegion = !!region;

        // Paint the header AND the scroll area in the expanded region's
        // SURFACE (a theatre names "theatre"; the theme decides what that is —
        // never a color from the model): fractional-scale rounding leaves
        // sub-pixel seams between the flexed header and the scroll area, and
        // painting both the same hides them. The footer is NOT painted — it
        // stays transparent so the chat input keeps the enclosing surface
        // behind its ink (Plans/Theme Environment, Stage 1). Collapsing
        // restores the header's film and the scroll area's transparency.
        const surfaceName = (expanded && region && typeof region.expandedRegionSurfaceName === "function")
            ? region.expandedRegionSurfaceName() : null;
        this.paintExpandedRegionSurface(surfaceName);

        if (expanded) {
            header.setHeight("auto"); // clear fit-content so flex sizes it (definite, so the tile's 100% resolves)
            header.setFlexGrow(1);
            header.setFlexShrink(1);
            header.setFlexBasis("0px");
            header.setMinHeight("0px");
            header.setBorderBottom(null); // the region owns its surface; no doubled rule
            scroll.setFlexGrow(0);
            this.headerHandleView().setOrder(0); // ride the top of the column
        } else if (hasRegion) {
            // a collapsed REGION keeps flex-basis 0 (height comes from grow),
            // so open/close is a pure flex-grow transition both ways
            header.setHeight("auto");
            header.setFlexGrow(0);
            header.setFlexShrink(1);
            header.setFlexBasis("0px");
            header.setMinHeight("0px");
            header.setBorderBottom(null); // a closed region draws no rule
            scroll.setFlexGrow(1);
            this.headerHandleView().setOrder(2);
        } else {
            // no region: the legacy hug-content header (e.g. a recovery button)
            header.setHeight("fit-content");
            header.setFlexGrow(0);
            header.setFlexShrink(0);
            header.setFlexBasis(null);
            header.setMinHeight(null);
            header.setBorderBottom("1px solid var(--sv-hairline)");
            scroll.setFlexGrow(1);
            this.headerHandleView().setOrder(2);
        }
        this.headerHandleView().setIsInverted(expanded);
        this.footerHandleView().setIsInverted(expanded);
        this.companionHandleView().setIsInverted(expanded); // it floats over the dark field too
        return this;
    }

    /**
     * @description Footer (chat input) collapse: a max-height slide with the
     * content fading alongside, per the prototype. The cap is a definite
     * value only during the motion (max-height:none cannot animate), then
     * lifts so a multiline input can grow freely. Sequencing uses addTimeout
     * — never transitionend, never a bare rAF (background tabs).
     * @param {Boolean} expanded
     * @returns {SvNavView}
     * @category Collapsible Regions
     */
    applyFooterRegionExpanded (expanded) {
        if (this._appliedFooterRegionExpanded === undefined) {
            this._appliedFooterRegionExpanded = true; // columns start expanded
        }
        if (this._appliedFooterRegionExpanded === expanded) {
            return this;
        }
        this._appliedFooterRegionExpanded = expanded;

        const footer = this.footerView();
        if (expanded) {
            footer.setCssProperty("visibility", null);
            footer.setMaxHeight("12em"); // slides 0 -> cap
            footer.setOpacity(1);
            this.addTimeout(() => {
                if (this._appliedFooterRegionExpanded === true) {
                    footer.setMaxHeight(null); // lift the cap for multiline growth
                }
            }, 360, "footerRegionMotion");
            this.footerHandleView().setMarginBottom("0px");
        } else {
            footer.setMaxHeight("12em"); // a definite FROM value...
            this.addTimeout(() => {
                if (this._appliedFooterRegionExpanded === false) {
                    footer.setMaxHeight("0px"); // ...slides cap -> 0
                    footer.setOpacity(0);
                    this.addTimeout(() => {
                        if (this._appliedFooterRegionExpanded === false) {
                            footer.setCssProperty("visibility", "hidden"); // unfocusable while collapsed
                        }
                    }, 360, "footerRegionMotion");
                }
            }, 16, "footerRegionMotion");
            // the pill becomes the column's bottom edge: keep its touch
            // target clear of the home-indicator gesture zone
            this.footerHandleView().setMarginBottom("env(safe-area-inset-bottom)");
        }
        return this;
    }

    /**
     * @description Applies the node's reading-measure hint
     * (nodeContentMaxWidth): the column's tile stack and footer content
     * center inside a maximum measure, via symmetric padding — NOT by
     * narrowing the views — so hairline dividers and the scrollbar keep
     * spanning the full column while the content sits in a centered
     * reading column. The HEADER stays full-bleed on purpose: it hosts
     * media like the session's TV band, which should span the column.
     * A null hint leaves the column untouched.
     * @returns {SvNavView} The current instance.
     * @category Layout
     */
    syncContentMaxWidth () {
        const node = this.node();
        const w = (node && node.nodeContentMaxWidth) ? node.nodeContentMaxWidth() : null;
        // centered at the measure, never closer to the edge than the content's
        // own gutter (a document's; 0 elsewhere) — a pane narrower than the
        // measure put a document's text flush against the column's edge
        const pad = w ? ("max(var(--sv-content-gutter), calc((100% - " + w + ") / 2))") : null;
        [this.tilesView(), this.footerView()].forEach(v => {
            if (v) {
                v.setPaddingLeft(pad);
                v.setPaddingRight(pad);
            }
        });
        // a previously-applied header inset must clear if the hint changes
        if (this.headerView()) {
            this.headerView().setPaddingLeft(null);
            this.headerView().setPaddingRight(null);
        }
        return this;
    }

    /**
     * @description Applies the node's nodeShowsScrollbar() hint to this column's
     * scroll view.
     *
     * Uses the STANDARD scrollbar properties rather than ::-webkit-scrollbar, for two
     * reasons: they work in Firefox as well as Chrome, and scrollbar-color takes theme
     * tokens — so the thumb is ink on parchment and paper on ink, instead of the
     * hardcoded #aaa the webkit rules use, which would look wrong on a light ground.
     * --sv-text-dim rather than --sv-hairline: a hairline is meant to be barely
     * there, and a scroll affordance has to be findable.
     *
     * Cleared (not just skipped) when the hint is false, so a node that changes its
     * mind — or a recycled view bound to a different node — does not keep a scrollbar
     * it no longer wants.
     * @returns {SvNavView}
     * @category Layout
     */
    syncScrollbarVisibility () {
        const node = this.node();
        const shows = !!(node && node.nodeShowsScrollbar && node.nodeShowsScrollbar());
        const sv = this.scrollView();
        if (!sv || sv.chatScroller()) {
            return this; // a chat's scroller shows its scrollbar only while the user scrolls
        }
        sv.setCssProperty("scrollbar-width", shows ? "thin" : null);
        sv.setCssProperty("scrollbar-color", shows ? "var(--sv-text-dim) transparent" : null);
        return this;
    }

    /**
     * @description Checks if the click to add view should be shown
     * @returns {boolean} True if the click to add view should be shown, false otherwise
     * @category Node Management
     */
    shouldShowClickToAddView () {
        const node = this.node();
        if (node) {
            return node.offersUserEdit(node.nodeCanAddSubnode()) && node.subnodesCount() === 0; // folds in the editability cascade
        }
        return false;
    }

    /**
     * @description Synchronizes the click to add view
     * @category Node Management
     */
    syncClickToAddView () {
        const v = this.clickToAddView();
        if (this.shouldShowClickToAddView()) {
            this.addSubviewIfAbsent(v);
            //v.unhideDisplay();
        } else {
            this.removeSubviewIfPresent(v);
            //v.hideDisplay();
        }
    }

    /**
     * @description Collapses the SvNavView
     * @category State
     */
    collapse () {
        if (!this.isCollapsed()) {
            this.hideDisplay();
            this.setIsCollapsed(true);
        }
        assert(this.isDisplayHidden());
    }

    /**
     * @description Uncollapses the SvNavView
     * @category State
     */
    uncollapse () {
        if (this.isCollapsed()) {
            this.unhideDisplay();
            this.syncOrientation();
            this.setIsCollapsed(false);
        }
        assert(!this.isDisplayHidden());
    }

    // --- the column's width: one writer ---

    /**
     * @description Writes this column's width: its width, minimum and
     * maximum, and its flex grow and shrink. NOTHING ELSE WRITES THEM for a
     * vertical column (Plans/Compaction Coordinator, "One method applies a
     * width"): a compaction pass hands over a new answer; an orientation
     * sync, a node sync and a reveal call this with none and get the last
     * answer again. A sync that wrote a width of its own would overwrite the
     * allocated one, and nothing would put it back.
     *
     * By the answer's width rule:
     *   - "fill": flexes into the leftover width, with no minimum;
     *   - "full": all the room it has;
     *   - "target": exactly its target width.
     * A column whose node hints a width keeps that as its minimum, held to
     * the fitting width, unless it fills.
     * Does nothing for a column laid out downward, or before the column is
     * in a stack.
     * @param {Object} [answer] - a new answer from a pass
     * @returns {SvNavView}
     * @category Layout
     */
    applyLayerAnswer (answer) {
        if (answer) {
            this.setLayerAnswer(answer);
        }
        const current = this.currentLayerAnswer();
        if (current && this.isVertical()) {
            this.writeWidthForRule(current);
            this.syncRightBorder(current); // whether the column ends the row is in the answer too
        }
        return this;
    }

    /**
     * @description The last answer given, or, for a column no pass has
     * reached yet, the answer its chain would get now (so a new column is
     * right the first time it is written).
     * @returns {Object|null}
     * @category Layout
     */
    currentLayerAnswer () {
        if (this.layerAnswer()) {
            return this.layerAnswer();
        }
        return this.stackView() ? this.stackView().layerAnswerNow() : null;
    }

    /**
     * @description Writes the styles of one width rule.
     * @param {Object} answer
     * @returns {SvNavView}
     * @category Layout
     */
    writeWidthForRule (answer) {
        if (answer.widthRule === "fill") {
            // Fill the leftover width by actually flexing: grow into the
            // slack the stack row leaves after its detail view (which may
            // host a companion) takes its share, and shrink rather than
            // overflow when the row is tight. width:null + flexGrow:0 would
            // only size to content, and width:100% would overrun a docked
            // companion.
            // A column that fills before the end starts from its target,
            // so the width left over is its own, or is shared evenly with
            // what follows (SvDetailView.updateOuterFlex), whatever its
            // content would measure.
            const fillsBeforeTheEnd = answer.trailingWidth !== null && answer.trailingWidth !== undefined;
            this.setFlexBasis(fillsBeforeTheEnd ? answer.targetWidth + "px" : null);
            this.setFlexGrow(1);
            this.setFlexShrink(1);
            this.setMinWidth("0px");
            this.setWidth(null);
            this.setMaxWidth(null);
            return this;
        }
        this.setFlexBasis(null);
        const isFull = answer.widthRule === "full";
        const hinted = this.hintedMinWidthWithin(answer.fitWidth);
        this.setFlexGrow(0);
        this.setFlexShrink(0);
        this.setWidth("100%");
        this.setMaxWidth(isFull ? "100%" : answer.targetWidth);
        this.setMinWidth(hinted !== null ? hinted : (isFull ? this.fullWidthMinWidth() : answer.targetWidth));
        return this;
    }

    /**
     * @description The minimum width this column's node hints
     * (nodeMinTileWidth), never more than the room there is. The hint
     * stamped as it was made the narration's 900px reading width 900px wide
     * in a 390px phone pane, its text running off both sides (2026-10-15).
     * @param {Number} fitWidth - the fitting width of the pass
     * @returns {Number|null} null when the node hints none
     * @category Layout
     */
    hintedMinWidthWithin (fitWidth) {
        const w = this.node() ? this.node().nodeMinTileWidth() : null;
        if (!w) {
            return null;
        }
        const available = fitWidth - 1;
        return available > 0 ? Math.min(w, available) : w;
    }

    /**
     * @description Gets the border style for edge movement
     * @returns {string} The border style for edge movement
     * @category Styling
     */
    edgeMoveBorderStyle () {
        return "1px rgba(255, 255, 255, 0.5) inset";
    }

    /**
     * @description Handles the beginning of a right edge pan gesture
     * @param {Object} aGesture - The gesture object
     * @category Gesture Handling
     */
    onRightEdgePanBegin (/*aGesture*/) {
        this.setBeforeEdgePanBorderRight(this.borderRight());
        this.setBorderRight(this.edgeMoveBorderStyle());
    }

    /**
     * @description Handles the movement of a right edge pan gesture
     * @param {Object} aGesture - The gesture object
     * @returns {SvNavView} The SvNavView instance
     * @category Gesture Handling
     */
    onRightEdgePanMove (aGesture) {
        const p = aGesture.currentPosition();
        const f = this.frameInDocument();
        const nw = Math.max(10, p.x() - f.x());
        this.node().setNodeMinTileWidth(nw);
        this.scheduleSyncToNode();
        return this;
    }

    /**
     * @description Handles the completion of a right edge pan gesture
     * @param {Object} aGesture - The gesture object
     * @category Gesture Handling
     */
    onRightEdgePanComplete (aGesture) {
        this.onRightEdgePanMove(aGesture);
        this.setBorderRight(this.beforeEdgePanBorderRight());
        this.setBeforeEdgePanBorderBottom(null);
        this.unhideTransition();
    }

    /**
     * @description Handles the beginning of a bottom edge pan gesture
     * @param {Object} aGesture - The gesture object
     * @category Gesture Handling
     */
    onBottomEdgePanBegin (/*aGesture*/) {
        this.setBeforeEdgePanBorderBottom(this.borderBottom());
        this.setBorderBottom(this.edgeMoveBorderStyle());
        this.hideTransition();
    }

    /**
     * @description Handles the movement of a bottom edge pan gesture
     * @param {Object} aGesture - The gesture object
     * @returns {SvNavView} The SvNavView instance
     * @category Gesture Handling
     */
    onBottomEdgePanMove (aGesture) {
        const p = aGesture.currentPosition();
        const f = this.frameInDocument();
        const newHeight = Math.max(10, p.y() - f.y());
        this.node().setNodeMinTileHeight(newHeight);
        this.scheduleSyncToNode();
        return this;
    }

    /**
     * @description Handles the completion of a bottom edge pan gesture
     * @param {Object} aGesture - The gesture object
     * @category Gesture Handling
     */
    onBottomEdgePanComplete (aGesture) {
        this.onBottomEdgePanMove(aGesture);
        this.setBorderBottom(this.beforeEdgePanBorderBottom());
        this.setBeforeEdgePanBorderBottom(null);
        this.unhideTransition();
    }

}.initThisClass());
