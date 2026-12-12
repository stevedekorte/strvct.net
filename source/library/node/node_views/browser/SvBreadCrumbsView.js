"use strict";

/** * @module library.node.node_views.browser
 */

/** * @class SvBreadCrumbsView
 * @extends SvFlexDomView
 * @classdesc The breadcrumb bar of an SvBrowserView: a back button plus one
 * clickable segment per node in the browser's selected node path.
 *
 * This is a plain view owned directly by the browser — it has no node and is
 * not a tile, so no synthetic breadcrumb node needs to be inserted into the
 * model graph. It is updated by its browser's childUpdatedNavPath() handler,
 * so it reflects only navigation beneath its own browser (multiple concurrent
 * browsers each get their own, isolated bar).
 *
 * Colors can be themed via CSS variables:
 *
 *     --SvBreadCrumbs-color
 *     --SvBreadCrumbs-current-color
 *     --SvBreadCrumbs-separator-color
 *     --SvBreadCrumbs-border-color
 */

(class SvBreadCrumbsView extends SvFlexDomView {

    initPrototypeSlots () {
        /**
         * @member {SvBrowserView} browserView - the browser whose path this bar reflects
         * @category Data
         */
        {
            const slot = this.newSlot("browserView", null);
            slot.setSlotType("SvBrowserView");
        }

        /**
         * @member {String} separatorString
         * @category Display
         */
        {
            const slot = this.newSlot("separatorString", "›");
            slot.setSlotType("String");
        }

        /**
         * @member {SvObservation} languageChangeObs - rebuilds crumb labels on language change
         * @category Observation
         */
        {
            const slot = this.newSlot("languageChangeObs", null);
            slot.setSlotType("SvObservation");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {SvButtonView} backButtonView - "←" shown at the left edge
         * while compaction is hiding leading crumbs; navigates one level up.
         * @category Compaction
         */
        {
            const slot = this.newSlot("backButtonView", null);
            slot.setSlotType("SvButtonView");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {Boolean} isPathCollapsed - true while the current node has
         * replaced the whole path with a single title + back arrow (see
         * nodeCollapsedBreadcrumbTitle). Compaction is skipped in this mode.
         * @category Display
         */
        {
            const slot = this.newSlot("isPathCollapsed", false);
            slot.setSlotType("Boolean");
        }
        /**
         * @member {SvFlexDomView} headerItemsView - The row of header items
         * at the bar's right end (SvViewableNode.nodeHeaderItems), or null.
         * @category Header Items
         */
        {
            const slot = this.newSlot("headerItemsView", null);
            slot.setSlotType("SvFlexDomView");
            slot.setAllowsNullValue(true);
        }
    }

    initPrototype () {
        this.setupCss();
    }

    setupCss () {
        SvWebDocument.shared().addStyleSheetString(`
            .SvBreadCrumbsView {
                scrollbar-width: none; /* Firefox: hide the horizontal scrollbar */
            }
            .SvBreadCrumbsView::-webkit-scrollbar {
                display: none; /* WebKit: hide the horizontal scrollbar */
            }

            .SvBreadCrumbLabel {
                font-size: 0.9em;
                font-family: var(--sv-face-display);
                letter-spacing: var(--sv-face-display-tracking);
                font-variant-caps: var(--sv-face-display-variant);
                color: var(--SvBreadCrumbs-color);
                transition: color 0.15s;
                cursor: pointer;
                white-space: nowrap;
                animation: SvBreadCrumbFadeIn 0.3s ease-in-out;
            }

            /* Crumbs whose node was already visible before the path change:
               the rebuild recreates every element, so without this the whole
               path would blink on each navigation — only genuinely NEW
               segments should fade in. */
            .SvBreadCrumbLabel.settled {
                animation: none;
            }

            .SvBreadCrumbLabel:hover {
                color: var(--SvBreadCrumbs-current-color);
            }

            .SvBreadCrumbLabel.current {
                color: var(--SvBreadCrumbs-current-color);
                cursor: default;
            }

            @keyframes SvBreadCrumbFadeIn {
                from { opacity: 0; }
                to { opacity: 1; }
            }

            .SvBreadCrumbSeparator {
                font-size: 0.9em;
                color: var(--SvBreadCrumbs-separator-color);
                padding: 0 0.5em;
                white-space: nowrap;
                /* the "›" glyph sits low in its line box; flex centering aligns the
                   box, not the glyph, so nudge it up to the optical center */
                transform: translateY(-0.08em);
            }
        `);
    }

    init () {
        super.init();
        this.setElementClassName("SvBreadCrumbsView");
        this.setAttribute(SvSelectionBoundary.attributeName(), ""); // a text selection stays inside it (tiles inside are boundaries too)
        this.setDisplay("flex");
        this.setFlexDirection("row");
        this.setAlignItems("center");
        this.setFlexGrow(0);
        this.setFlexShrink(0);
        this.setWidth("100%");
        this.setMinHeight("55px");
        this.setPaddingLeft("1em");
        this.setPaddingRight("1em");
        this.setBorderBottom("1px solid var(--SvBreadCrumbs-border-color)");
        // Transparent by default so the bar shows whatever surface its
        // container paints (see SvBrowserView.syncSurfaceFromNode): that is how
        // the app's breadcrumbs and a companion's — the same view class — end
        // up on different surfaces with no subclass of this view. A theme may
        // still give the bar its own surface by defining the token.
        this.setBackgroundColor("var(--SvBreadCrumbs-bg)");
        // A too-wide path COMPACTS (updateCompaction hides leading crumbs
        // behind a back button) rather than squishing crumbs into unreadable
        // fragments. overflow-x:auto (scrollbar hidden via CSS) remains only
        // as a fallback for a single crumb wider than the whole bar.
        this.setCssProperty("overflow-x", "auto");
        this.setCssProperty("overflow-y", "hidden");
        this.setWhiteSpace("nowrap");
        this.turnOffUserSelect();

        this.setAriaRole("navigation");
        this.setAriaLabel("Breadcrumb");

        this.setLanguageChangeObs(SvNotificationCenter.shared().newObservation().setName("svI18nLanguageChanged").setObserver(this).startWatching());

        // Re-compact when the bar itself resizes — the companion panel docks/
        // undocks and columns change width without any window resize, so a
        // window-level hook isn't enough.
        this._resizeObserver = new ResizeObserver(() => {
            this.scheduleMethod("updateCompaction");
        });
        this._resizeObserver.observe(this.element());

        return this;
    }

    prepareToRetire () {
        if (this._resizeObserver) {
            this._resizeObserver.disconnect();
            this._resizeObserver = null;
        }
        return super.prepareToRetire();
    }

    /**
     * @description Handles the i18n language change notification — rebuilds crumb labels.
     * @category Event Handling
     */
    svI18nLanguageChanged (/*aNote*/) {
        this.scheduleMethod("setupPathViews");
        return this;
    }

    /**
     * @description Called by the browser when its navigation path changes.
     * @returns {SvBreadCrumbsView} The current instance.
     * @category Synchronization
     */
    didChangeBrowserPath () {
        this.scheduleMethod("setupPathViews");
        return this;
    }

    /**
     * @description Crumb labels are captured at build time, so a path node
     * renamed AFTER navigation (a party seat filling in with the chosen
     * character's name, a session titled by its first scene) left a stale
     * crumb. Watch the rendered path nodes and rebuild only when a label
     * actually changed — onUpdatedNode fires constantly on active nodes
     * (every stream chunk of a chat), so the label comparison is the gate
     * that keeps this from re-rendering the bar per chunk.
     * @param {Array} pathNodes
     * @category Synchronization
     */
    watchPathNodeLabels (pathNodes) {
        (this._pathLabelObservations || []).forEach((o) => o.stopWatching());
        this._pathLabelObservations = pathNodes.map((n) => this.watchForNoteFrom("onUpdatedNode", n).setSendName("onPathNodeUpdated"));
        this._watchedPathLabels = new Map(pathNodes.map((n) => [n, this.labelForPathNode(n)]));
    }

    labelForPathNode (node) {
        const collapsed = (node && node.nodeCollapsedBreadcrumbTitle) ? node.nodeCollapsedBreadcrumbTitle() : null;
        return collapsed || this.titleForNode(node);
    }

    onPathNodeUpdated (aNote) {
        const n = aNote.sender();
        if (!this._watchedPathLabels || !this._watchedPathLabels.has(n)) {
            return;
        }
        const label = this.labelForPathNode(n);
        if (this._watchedPathLabels.get(n) !== label) {
            this._watchedPathLabels.set(n, label);
            this.scheduleMethod("setupPathViews");
        }
    }

    /**
     * @description The selected node path of this bar's browser, beginning
     * with the browser's root node.
     * @returns {Array} The path nodes.
     * @category Data
     */
    pathNodes () {
        const browser = this.browserView();
        if (browser && browser.stackView() && browser.stackView().node()) {
            return browser.stackView().selectedNodePathArray();
        }
        return [];
    }

    /**
     * @description Marks the last crumb as the current location for assistive
     * technology (`aria-current="location"`, the ARIA breadcrumb pattern) and
     * clears the mark from the others.
     * @param {Array} crumbViews The crumb segment views, in path order.
     * @returns {SvBreadCrumbsView} The current instance.
     * @category Accessibility
     */
    markCurrentCrumb (crumbViews) {
        const last = crumbViews.length - 1;
        crumbViews.forEach((view, i) => view.setAriaCurrent(i === last ? "location" : null));
        return this;
    }

    /**
     * @description Rebuilds the crumb segment views from the current path.
     * @returns {SvBreadCrumbsView} The current instance.
     * @category View Creation
     */
    setupPathViews () {
        this.removeAllSubviews();

        const pathNodes = this.pathNodes();
        this.watchPathNodeLabels(pathNodes);

        // Collapsed mode: the current node may replace the whole path with a
        // single title + back arrow (nodeCollapsedBreadcrumbTitle — e.g. the
        // session chat shows the session's name instead of the full path).
        const currentNode = pathNodes.length > 0 ? pathNodes[pathNodes.length - 1] : null;
        const collapsedTitle = (currentNode && currentNode.nodeCollapsedBreadcrumbTitle) ? currentNode.nodeCollapsedBreadcrumbTitle() : null;
        this.setIsPathCollapsed(!!collapsedTitle);
        if (collapsedTitle) {
            this._lastRenderedPathNodes = []; // next normal render fades in fresh
            this.setBackButtonView(this.newBackButton());
            this.addSubview(this.backButtonView());
            const collapsedCrumb = this.newCollapsedCrumbView(collapsedTitle);
            this.addSubview(collapsedCrumb);
            this.markCurrentCrumb([collapsedCrumb]);
            this.addHeaderItemsView(pathNodes);
            return this;
        }

        // The rebuild recreates every crumb element, which would replay the
        // fade-in animation on the WHOLE path. Diff the rendered segments
        // against the previous render (by node identity) and mark the common
        // prefix "settled" so only the segments that actually changed fade in.
        const renderedNodes = pathNodes.filter((node) => this.titleForNode(node) !== "");
        const previousNodes = this._lastRenderedPathNodes || [];
        let settledCount = 0;
        while (settledCount < renderedNodes.length
            && settledCount < previousNodes.length
            && renderedNodes[settledCount] === previousNodes[settledCount]) {
            settledCount++;
        }
        this._lastRenderedPathNodes = renderedNodes;

        // Back button sits at the left edge; compaction unhides it only while
        // leading crumbs are hidden (see updateCompaction).
        this.setBackButtonView(this.newBackButton());
        this.addSubview(this.backButtonView());

        let isFirst = true;
        let renderedIndex = 0;
        const crumbViews = [];
        pathNodes.forEach((node, i) => {
            const title = this.titleForNode(node);
            if (title === "") {
                return; // skip unlabeled segments (e.g. an untitled root model node)
            }
            if (!isFirst) {
                this.addSubview(this.newSeparatorView());
            }
            isFirst = false;
            const isSettled = (renderedIndex < settledCount);
            renderedIndex++;
            const crumbView = this.crumbViewForNode(node, i, pathNodes, isSettled);
            crumbViews.push(crumbView);
            this.addSubview(crumbView);
        });
        this.markCurrentCrumb(crumbViews);
        this.addHeaderItemsView(pathNodes);

        this.scheduleMethod("updateCompaction");
        return this;
    }

    /**
     * @description Compacts the path to fit the bar's width: hides leading
     * crumb/separator pairs (never the current crumb) until the remainder
     * fits, showing the back button while anything is hidden. Runs after
     * every rebuild and on every bar resize (ResizeObserver). When everything
     * fits, all crumbs show and the back button hides. The overflow-x:auto
     * scroll remains only as a fallback for the degenerate case of a single
     * crumb wider than the bar.
     * @returns {SvBreadCrumbsView} The current instance.
     * @category Layout
     */
    updateCompaction () {
        if (this.isPathCollapsed()) {
            return this; // collapsed mode is always [back, title]; nothing to compact
        }
        const e = this.element();
        const views = this.crumbSubviews();
        const back = this.backButtonView();
        if (!e || !e.isConnected || !back || views.length < 2) {
            return this;
        }

        // Subview order: [back, crumb, sep, crumb, sep, …, currentCrumb].
        // Try the full path with the back button hidden. Only if that overflows
        // do we show ← and drop leading (crumb, separator) pairs. The current
        // crumb is never hidden.
        views.forEach(v => v.unhideDisplay());
        back.hideDisplay();
        if (e.scrollWidth <= e.clientWidth) {
            e.scrollLeft = e.scrollWidth;
            return this;
        }

        back.unhideDisplay();
        let i = 1;
        while (e.scrollWidth > e.clientWidth && i < views.length - 1) {
            views[i].hideDisplay();
            if (i + 1 < views.length - 1) {
                views[i + 1].hideDisplay();
            }
            i += 2;
        }

        // Fallback for a single crumb wider than the bar: keep its tail visible.
        e.scrollLeft = e.scrollWidth;
        return this;
    }

    /**
     * @description The back button, crumbs and separators: every subview
     * but the header items, which compaction never hides.
     * @returns {Array<SvDomView>}
     * @category Layout
     */
    crumbSubviews () {
        return this.subviews().filter(v => v !== this.headerItemsView());
    }

    /**
     * @description The header items of every node on the path, root first
     * (see SvViewableNode.nodeHeaderItems), without repeats.
     * @param {Array<SvNode>} pathNodes
     * @returns {Array<SvNode>}
     * @category Header Items
     */
    headerItemsForPath (pathNodes) {
        const items = pathNodes.map(n => (n.nodeHeaderItems ? n.nodeHeaderItems() : null) || []).flat();
        return Array.from(new Set(items));
    }

    /**
     * @description Adds the header items, a row at the bar's right end,
     * after the crumbs. None on the path: no row.
     * @param {Array<SvNode>} pathNodes
     * @returns {SvBreadCrumbsView}
     * @category Header Items
     */
    addHeaderItemsView (pathNodes) {
        const items = this.headerItemsForPath(pathNodes);
        this.setHeaderItemsView(items.length > 0 ? this.newHeaderItemsView(items) : null);
        if (this.headerItemsView()) {
            this.addSubview(this.headerItemsView());
        }
        return this;
    }

    newHeaderItemsView (items) {
        const row = SvFlexDomView.clone();
        row.setElementClassName("SvHeaderItems");
        row.setDisplay("flex");
        row.setFlexDirection("row");
        row.setAlignItems("center");
        row.setFlexShrink(0);
        row.setMarginLeft("auto"); // pushes the row to the bar's right end
        row.setPaddingLeft("1em");
        row.setCssProperty("gap", "1.25em");
        items.forEach(node => row.addSubview(this.newHeaderItemView(node)));
        return row;
    }

    newHeaderItemView (node) {
        const v = SvButtonView.clone();
        v.setDisplay("inline-block");
        v.setWidth("fit-content");
        v.setHeight("fit-content");
        v.setFlexShrink(0);
        v.setPaddingLeft("0em");
        v.setPaddingRight("0em");
        v.titleView().setPaddingLeft("0em");
        v.titleView().setPaddingRight("0em");
        v.titleView().setElementClassName("SvBreadCrumbLabel SvHeaderItemLabel settled");
        v.setTitle(this.titleForNode(node));
        v.setInfo(node);
        v.setTarget(this);
        v.setAction("onClickHeaderItem");
        return v;
    }

    /**
     * @description A header item was clicked: opens its url, given the
     * path the user is on.
     * @param {SvButtonView} itemView
     * @returns {SvBreadCrumbsView}
     * @category Header Items
     */
    onClickHeaderItem (itemView) {
        const node = itemView.info();
        const url = node.nodeLinkUrl ? node.nodeLinkUrl(this.pathNodes()) : null;
        if (url) {
            SvWebBrowserWindow.shared().openUrl(url);
        }
        return this;
    }

    /**
     * @description Whether the current path has a parent crumb to return to.
     * @returns {Boolean}
     * @category Navigation
     */
    canNavigateBack () {
        return this.pathNodes().length >= 2;
    }

    /**
     * @description Creates the "←" back button shown while leading crumbs are
     * compacted away. Clicking navigates one level up (the crumb before the
     * current one), matching the retired SvBreadCrumbsTile behavior.
     * @returns {SvButtonView} The back button view.
     * @category View Creation
     */
    newBackButton () {
        const v = SvButtonView.clone();
        v.setDisplay("inline-block");
        v.setWidth("fit-content");
        v.setHeight("fit-content");
        v.setFlexShrink(0);
        v.setPaddingLeft("0em");
        v.setPaddingRight("0em");
        v.titleView().setPaddingLeft("0em");
        v.titleView().setPaddingRight("0.5em");
        v.titleView().setElementClassName("SvBreadCrumbLabel");
        v.setTitle("←");
        v.setTarget(this);
        v.setAction("onClickBackButton");
        return v;
    }

    /**
     * @description Creates the single title crumb shown in collapsed mode
     * (see nodeCollapsedBreadcrumbTitle). Clicking it navigates one level up,
     * matching the back arrow beside it.
     * @param {String} title The collapsed title.
     * @returns {SvButtonView} The crumb view.
     * @category View Creation
     */
    newCollapsedCrumbView (title) {
        const v = SvButtonView.clone();
        v.setDisplay("inline-block");
        v.setWidth("fit-content");
        v.setHeight("fit-content");
        v.setFlexShrink(1); // a long session title may need to ellipsize
        v.setPaddingLeft("0em");
        v.setPaddingRight("0em");
        v.titleView().setPaddingLeft("0em");
        v.titleView().setPaddingRight("0em");
        v.titleView().setOverflow("hidden");
        v.titleView().setTextOverflow("ellipsis");
        v.titleView().setElementClassName("SvBreadCrumbLabel current");
        v.setTitle(title);
        v.setTarget(this);
        v.setAction("onClickBackButton");
        return v;
    }

    /**
     * @description Navigates one level up from the current crumb.
     * @returns {SvBreadCrumbsView} The current instance.
     * @category Event Handling
     */
    onClickBackButton () {
        const pathNodes = this.pathNodes();
        if (pathNodes.length < 2) {
            return this;
        }
        const target = pathNodes.slice(0, pathNodes.length - 1);
        // An anchored-tabs node and its tab are one level: the node always
        // shows a tab, so "the node with no tab" is not a place to go back
        // to, and selecting it changed nothing (the arrow seemed dead).
        // Back from a tab's top leaves the anchored node.
        const last = target[target.length - 1];
        if (target.length > 1 && last.nodeSubnodesAreAnchoredTabs && last.nodeSubnodesAreAnchoredTabs()) {
            target.pop();
        }
        // a path after the browser's own root node
        return this.requestSelectPath(target.slice(1));
    }

    titleForNode (node) {
        let title = null;
        if (node.translatedValueOfSlotNamed) {
            title = node.translatedValueOfSlotNamed("title");
        } else if (node.title) {
            title = node.title();
        }
        return (title === null || title === undefined) ? "" : String(title);
    }

    /**
     * @description Creates a clickable crumb segment for a path node.
     * @param {SvNode} node The node.
     * @param {number} i The index within the path.
     * @param {Array} pathNodes The full path.
     * @param {boolean} [isSettled] True when this node was already visible before the path change — suppresses the fade-in.
     * @returns {SvButtonView} The crumb view.
     * @category View Creation
     */
    crumbViewForNode (node, i, pathNodes, isSettled = false) {
        const isCurrent = (i === pathNodes.length - 1);

        const v = SvButtonView.clone();
        v.setDisplay("inline-block");
        v.setWidth("fit-content");
        v.setHeight("fit-content");
        v.setFlexShrink(0); // keep full labels; the bar scrolls rather than squishing crumbs
        v.setPaddingLeft("0em");
        v.setPaddingRight("0em");
        v.titleView().setPaddingLeft("0em");
        v.titleView().setPaddingRight("0em");
        v.titleView().setOverflow("hidden");
        v.titleView().setTextOverflow("ellipsis");
        v.titleView().setElementClassName("SvBreadCrumbLabel" + (isCurrent ? " current" : "") + (isSettled ? " settled" : ""));
        v.setTitle(this.titleForNode(node));

        if (!isCurrent) {
            // the path *after* the browser's own root node
            v.setInfo(pathNodes.slice(1, i + 1));
            v.setTarget(this);
            v.setAction("onClickPathComponent");
        }

        return v;
    }

    /**
     * @description Navigates the browser back to the clicked crumb's level.
     * @param {SvButtonView} crumbView The clicked crumb.
     * @returns {SvBreadCrumbsView} The current instance.
     * @category Event Handling
     */
    onClickPathComponent (crumbView) {
        return this.requestSelectPath(crumbView.info().shallowCopy());
    }

    /**
     * @description Asks the browser to select a path, with retry so a
     * lazily-materialized column does not swallow the click.
     * @param {Array} subpath Nodes after the browser root.
     * @returns {SvBreadCrumbsView}
     * @category Navigation
     */
    requestSelectPath (subpath) {
        const browser = this.browserView();
        if (!browser) {
            return this;
        }
        browser.navigate(SvNavigationRequest.toPath(subpath).setCause("user"));
        // popping to the root unselects without firing a path-change note,
        // so rebuild the crumbs explicitly
        this.scheduleMethod("setupPathViews");
        return this;
    }

    /**
     * @description Creates a separator between crumb segments.
     * @returns {SvTextView} The separator view.
     * @category View Creation
     */
    newSeparatorView () {
        const v = SvTextView.clone();
        v.setElementClassName("SvBreadCrumbSeparator");
        v.setString(this.separatorString());
        v.setFlexShrink(0); // keep separators full-size; the bar scrolls instead
        return v;
    }

}.initThisClass());
