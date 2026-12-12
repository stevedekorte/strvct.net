"use strict";

/** * @module library.node.node_views.browser.stack.SvTilesView
 */

/** * @class SvTilesView
 * @extends SvScrollContentView
 * @classdesc Contains array of SvTile (and SvTile decendant class) views.
 * Parent is a SvStackScrollView, whose parent is a SvNavView.


 */

(class SvTilesView extends SvScrollContentView {

    /**
     * @static
     * @description Class slots: whether the grid's style sheet is on the
     * page (SvTilesView_grid).
     * @category Initialization
     */
    static initClass () {
        this.newClassSlot("hasAddedGridCss", false);
    }

    initPrototypeSlots () {
        /**
         * @member {Array} tiles
         * @category Data
         */
        {
            const slot = this.newSlot("tiles", null);
            slot.setSlotType("Array");
        }
        /**
         * @member {Boolean} allowsCursorNavigation
         * @category Navigation
         */
        {
            const slot = this.newSlot("allowsCursorNavigation", true);
            slot.setSlotType("Boolean");
        }
        /**
         * @member {SvDomView} tilePlaceHolder - the gap a drag leaves where
         * the tile would land. A plain view, not a tile: typed "SvTile", its
         * setter refused it, so the slot stayed null and every reorder by
         * drag failed an assertion (found 2026-11-23).
         * @category UI
         */
        {
            const slot = this.newSlot("tilePlaceHolder", null);
            slot.setSlotType("SvDomView");
            slot.setAllowsNullValue(true);
        }
        /**
         * @member {Boolean} hasPausedSync
         * @category State
         */
        {
            const slot = this.newSlot("hasPausedSync", false);
            slot.setSlotType("Boolean");
        }
        /*
        {
            const slot = this.newSlot("isColumnInspecting", false);
            slot.setSlotType("Boolean");
        }
        */
    }

    initPrototype () {
    }

    /**
     * @description Initializes the SvTilesView
     * @returns {SvTilesView}
     * @category Initialization
     */
    init () {
        super.init();
        //this.setDisplay("block"); // if block is used, there with be gaps between rows despite 0 margins!
        this.setDisplay("flex");


        this.setPosition("relative");
        //this.setFlexBasis("fit-content");
        //this.setFlexGrow(0);
        //this.setFlexShrink(0);
        this.makeOrientationRight();

        this.setOverflow("hidden");
        this.setOverflowScrolling("auto");

        this.setMsOverflowStyle("none");
        this.setUserSelect("none");

        /*
        this.setMinAndMaxWidth("fit-content")
        this.setMinAndMaxHeight("fit-content")
        */
        //this.setBorder("3px solid blue")

        this.setIsDebugging(false);
        this.setIsRegisteredForKeyboard(true);
        this.setAcceptsFirstResponder(true);
        this.setAttribute("data-routes-keys-to-tiles", ""); // its tiles show the cursor, not a focus ring on the list (_css.css)

        this.setUserSelect("none");
        this.addGestureRecognizer(SvPinchGestureRecognizer.clone()); // for pinch open to add tile
        this.addGestureRecognizer(SvTapGestureRecognizer.clone()); // for pinch open to add tile

        this.setIsRegisteredForBrowserDrop(true);

        //this.setBorder("1px dashed red");
        this.setDefaultSubviewProto(SvTitledTile);

        // Accessibility: list container role
        this.setAriaRole("list");

        return this;
    }

    // --- helpers ---
    // subview path: SvStackView -> SvNavView -> SvScrollView -> SvTilesView -> Tiles

    /**
     * @description Gets the SvNavView
     * @returns {SvNavView|null}
     * @category Navigation
     */
    navView () {
        if (this.isInlineNested()) {
            return null; // inside a section of an inline document: no column of its own
        }
        const sv = this.scrollView();
        if (!sv) {
            return null;
        }
        return sv.parentView();
    }

    /**
     * @description Gets the SvStackView
     * @returns {SvStackView|null}
     * @category Navigation
     */
    stackView () {
        const nv = this.navView();
        if (!nv) {
            return null;
        }
        return nv.parentView();
    }

    /*
    browser () {
        return this.stackView();
    }
    */

    // --- title ---

    /**
     * @description Gets the title
     * @returns {string}
     * @category UI
     */
    title () {
        return this.node() ? this.node().title() : "";
    }

    // --- accessing tiles ---

    /**
     * @description Gets the tiles
     * @returns {Array}
     * @category Data
     */
    tiles () {
        return this.subviews();
    }

    /**
     * @description Adds a tile
     * @param {SvTile} v - The tile to add
     * @returns {SvTile}
     * @category Data
     */
    addTile (v) {
        return this.addSubview(v);
    }

    /**
     * @description Removes a tile
     * @param {SvTile} v - The tile to remove
     * @returns {SvTile}
     * @category Data
     */
    removeTile (v) {
        return this.removeSubview(v);
    }

    /**
     * @description Gets tiles with nodes
     * @param {Array} nodeArray - Array of nodes
     * @returns {Array}
     * @category Data
     */
    tilesWithNodes (nodeArray) {
        return nodeArray.map(node => this.tileWithNode(node));
    }

    /**
     * @description Gets tile with node
     * @param {Node} aNode - The node
     * @returns {SvTile|undefined}
     * @category Data
     */
    tileWithNode (aNode) {
        const exact = this.tiles().detect(tile => tile.nodeTileLink() === aNode);
        if (exact) {
            return exact;
        }
        // Bus snapshots replace live instances. Breadcrumb paths still hold
        // the old refs; match the surviving tile by a stable identity.
        return this.tiles().detect(tile => this.tileMatchesReplacedNode(tile, aNode));
    }

    /**
     * @description True when a tile's linked node is the replacement for a
     * path node that no longer exists (same characterId, or unique type+title).
     * @param {SvTile} tile
     * @param {SvNode} aNode
     * @returns {Boolean}
     * @category Data
     */
    tileMatchesReplacedNode (tile, aNode) {
        const linked = tile.nodeTileLink();
        if (!linked || !aNode || linked === aNode) {
            return false;
        }
        if (this.stableNodeKey(linked) && this.stableNodeKey(linked) === this.stableNodeKey(aNode)) {
            return true;
        }
        return this.isUniqueTypeAndTitleMatch(linked, aNode);
    }

    stableNodeKey (node) {
        const id = (node.characterId && node.characterId()) ? String(node.characterId()) : "";
        return id.length > 0 ? id : null;
    }

    isUniqueTypeAndTitleMatch (linked, aNode) {
        if (linked.svType() !== aNode.svType()) {
            return false;
        }
        if (linked.title() !== aNode.title()) {
            return false;
        }
        const matches = this.tiles().filter(tile => {
            const n = tile.nodeTileLink();
            return n && n.svType() === aNode.svType() && n.title() === aNode.title();
        });
        return matches.length === 1;
    }


    /**
     * @description Gets index of tile
     * @param {SvTile} aTile - The tile
     * @returns {number}
     * @category Data
     */
    indexOfTile (aTile) {
        // we might want this to be based on flex view order instead,
        // so best to keep it abstract
        return this.indexOfSubview(aTile);
    }

    /**
     * @description Gets tile at index
     * @param {number} anIndex - The index
     * @returns {SvTile}
     * @category Data
     */
    tileAtIndex (anIndex) {
        return this.subviews().at(anIndex);
    }
    /**
     * @description Gets max tile width
     * @returns {number}
     * @category UI
     */
    maxTileWidth () {
        if (this.tiles().length === 0) {
            return 0;
        }

        const maxWidth = this.tiles().maxValue(tile => tile.desiredWidth());
        return maxWidth;
    }

    // --- sync ---

    /**
     * @description Syncs from node
     * @returns {SvTilesView}
     * @category Sync
     */
    /**
     * @description A selected tile that now shows another instance of its
     * node changes the navigation: the next column must show the new
     * instance, not the one it replaced.
     * @param {SvTile} tile
     */
    didRebindSubview (tile) {
        if (tile.isSelected && tile.isSelected()) {
            this.didChangeNavSelection();
        }
    }

    /**
     * @description The role of this container of tiles: the node's
     * nodeChildrenAriaRole (a "listbox" of options), or "list".
     * @returns {String}
     * @category Accessibility
     */
    containerAriaRole () {
        const node = this.node();
        return (node && node.nodeChildrenAriaRole()) || "list";
    }

    syncFromNode () {
        this.syncOrientation(); // implemented in Tiles_orientation.js
        this.syncInlineLayout(); // SvTilesView_inline: a document's sections
        this.syncGridLayout(); // SvTilesView_grid: cells that wrap
        super.syncFromNode();
        this.syncGridCells(); // SvTilesView_grid: a cell that fills its row

        // Accessibility: sync role, label and opt-in live region from node
        const node = this.node();
        if (node) {
            this.setAriaRole(this.containerAriaRole());
            this.setAriaLabel(this.ariaLabel());
            this.setAriaLive(this.ariaLive());
            // Theming: the node's class, so a theme can style one kind of
            // list ([data-node-type="SvDayOfMonthField"]). An attribute, not
            // a class: tiles already carry their node's class, and a rule
            // for the field's tile must not also match its list.
            this.setAttribute("data-node-type", node.svType());
        }

        /*
        if (this.node().nodeMinTileHeight()) {
            this.setMinAndMaxHeight(this.node().nodeMinTileHeight());
        }
        */

        // NOTE: We intentionally do NOT collapse the downstream column here when a sync
        // leaves this column with no selection. An empty selection is ambiguous: it can
        // mean "nothing was ever selected" (leave the nav alone) or "the selected node
        // was just destroyed" (collapse). Firing didChangeNavSelection() on every empty
        // sync can't tell these apart and over-collapses — which is why this was disabled.
        // The destroyed-selected-node case is instead handled precisely by
        // SvStackView.nodeBecameOrphan(), which keys off the model's nodeBecameOrphan note
        // (a real parentNode->null transition), so it collapses only when the selected
        // node is actually gone.
        // if (this.selectedTiles().length === 0) { this.didChangeNavSelection(); }
        return this;
    }

    /**
     * @description Gets subview proto for subnode
     * @param {Node} aSubnode - The subnode
     * @returns {SvTile}
     * @category Initialization
     */
    subviewProtoForSubnode (aSubnode) {
        const section = this.inlineSectionProtoFor(aSubnode); // SvTilesView_inline: shown in place
        if (section) {
            return section;
        }
        let proto = aSubnode.nodeTileClass(); // we need this to get tile versions of view

        if (!proto) {
            proto = this.defaultSubviewProto();
        }

        return proto;
    }

    /**
     * @description Called when node changes
     * @returns {SvTilesView}
     * @category Sync
     */
    didChangeNode () {
        super.didChangeNode();

        if (this.node() && this.node().nodeTilesStartAtBottom()) {
            this.setTransition("none");
            this.setAnimation("none");
            this.element().style.scrollBehavior = "auto";
            this.element().offsetHeight; // force reflow
            this.addWeakTimeout(() => { this.scrollToBottom(); }, 0);
            //this.tile().last().scrollIntoView();
        }

        return this;
    }


    // --- duplicating tiles ---

    /**
     * @description Duplicates selected tile
     * @category Data
     */
    duplicateSelectedTile () {
        const node = this.node();
        const tile = this.selectedTile();
        const canAdd = node.offersUserEdit(node.nodeCanAddSubnode()); // folds in the editability cascade
        if (tile && canAdd) {
            const canCopy = !Type.isNullOrUndefined(tile.node().copy);
            if (canCopy) {
                //this.logDebug(" duplicate selected tile " + this.selectedTile().node().title());
                const subnode = tile.node();
                const newSubnode = subnode.copy();
                const index = node.indexOfSubnode(subnode);
                node.addSubnodeAt(newSubnode, index);
                this.scheduleSyncFromNode();
            }
        }
    }

    /**
     * @description Duplicates selected tiles
     * @returns {SvTilesView}
     * @category Data
     */
    duplicateSelectedTiles () {
        const node = this.node();
        if (!node.offersUserEdit(node.nodeCanAddSubnode())) { // a duplicate is an add: not where adding isn't offered, nor in a read-only subtree
            return this;
        }
        const newNodes = [];

        this.selectedTiles().forEach(tile => {
            const i = this.indexOfSubview(tile);
            const dupNode = tile.node().duplicate();
            newNodes.push(dupNode);
            node.addSubnodeAt(dupNode, i + 1);
        });
        this.unselectAllTiles();
        this.syncFromNodeNow();

        // TODO: unselect current tiles at browser level
        newNodes.forEach(newNode => {
            const newTile = this.tileWithNode(newNode);
            if (newTile) {
                newTile.select();
            }
        });

        return this;
    }

    // --- inspecting ---

    /**
     * @description Checks if inspecting
     * @returns {boolean}
     * @category State
     */
    isInspecting () {
        /*
        if (this.isColumnInspecting()) {
            return true;
        }
        */
        // see if the tile that selected this column is being inspected
        const prev = this.previousItemSet();
        if (prev) {
            const tile = prev.selectedTile();
            if (tile) {
                return tile.isInspecting();
            }
        }
        return false;
    }

    /*
    setIsColumnInspecting (aBool) {
        if (this._isColumnInspecting !== aBool) {
            this._isColumnInspecting = aBool;
            this.scheduleSyncFromNode();
        }
        return this;
    }
    */

    // -----------------------------

    /**
     * @description Gets column index
     * @returns {number}
     * @category Navigation
     */
    columnIndex () {
        return this.parentViewsOfClass(SvStackView).length;
    }

    // next column

    /**
     * @description Gets next column
     * @returns {SvTilesView|null}
     * @category Navigation
     */
    nextColumn () {
        const nsv = this.stackView().nextStackView();
        if (nsv) {
            return nsv.navView().tilesView();
        }
        return null;
    }

    // previous column

    /**
     * @description Gets previous item set
     * @returns {SvTilesView|null}
     * @category Navigation
     */
    previousItemSet () {
        if (this.stackView()) {
            const ps = this.stackView().previousStackView();
            if (ps) {
                return ps.navView().tilesView();
            }
        }
        return null;
    }

    // --- editing ---

    /**
     * @description Handles double click event
     * @param {Event} event - The double click event
     * @returns {boolean}
     * @category Events
     */
    onDoubleClick (/*event*/) {
        //this.logDebug(".onDoubleClick()");
        return true;
    }

    // --- debugging ---

    /*
    setNode (aNode) {
        if (this.node() && Type.isNull(aNode)) {
            console.log(this.svDebugId() + " setNode(null)");

        }
        super.setNode(aNode);
        return this;
    }
    */

    // --- browser drop ---

    /**
     * @description Handles browser drop chunk
     * @param {Object} dataChunk - The data chunk
     * @category Events
     */
    onBrowserDropChunk (dataChunk) {
        const node = this.node();
        console.log("[SvTilesView] onBrowserDropChunk mimeType:", dataChunk.mimeType(), "node:", node ? node.title() : "(none)");

        if (node && !node.effectiveUserEditability()) {
            node.noteUserEditRefused(); // a read-only subtree (the editability cascade): say so, don't drop
        } else if (node) {
            node.onBrowserDropChunk(dataChunk);
        }
        this.scheduleSyncFromNode();
    }

    /*
    scheduleSyncFromNode () {
        console.warn(this.svTypeId() + " scheduleSyncFromNode");
        return super.scheduleSyncFromNode();
    }
    */

    // copy and paste keyboard events

    onMetaLeft_c_KeyDown (/*event*/) {
        // MacOScopy
        this.logDebug("onMetaLeft_c_KeyDown");
    }

    onMetaLeft_v_KeyDown (/*event*/) {
        // MacOS paste
        this.logDebug("onMetaLeft_v_KeyDown");
    }

    onControl_c_KeyDown (/*event*/) {
        // Windows copy
        this.logDebug("onControl_c_KeyDown");
    }

    onControl_v_KeyDown (/*event*/) {
        // Windows paste
        this.logDebug("onControl_v_KeyDown");
    }

}.initThisClass());
