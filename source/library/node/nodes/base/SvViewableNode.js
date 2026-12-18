/**
 * @module library.node.nodes.base
 */

"use strict";

/**
 * @class SvViewableNode
 * @extends SvInspectableNode
 * @classdesc Class for handling a node's connection to the user interface.
 * Views can reference nodes, but nodes should not reference views.
 * Views can query nodes for info or tell them to take actions, but otherwise
 * nodes should only communicate with views via notfications.
 *
 * SvNode -> SvTitledNode -> SvInspectableNode -> SvViewableNode -> SvStyledNode -> SvBaseNode -> StorableNode
 */
(class SvViewableNode extends SvInspectableNode {

    initPrototypeSlots () {
        /**
         * @member {string|null} nodeViewClassName
         * @category View
         */
        {
            const slot = this.newSlot("nodeViewClassName", null);
            slot.setAllowsNullValue(true);
            slot.setSlotType("String");
        }

        /**
         * @member {string} nodeTileClassName
         * @category View
         */
        {
            const addSlot = (name, path, label, values) => {
                const slot = this.newSlot(name, "");
                slot.setInspectorPath(path);
                slot.setLabel(label);
                slot.setShouldStoreSlot(true);
                slot.setDuplicateOp("copyValue");
                slot.setSlotType("String");
                slot.setValidValues(values);
                slot.setCanInspect(true);
                slot.setInspectorPath("Node/Viewable");

                return slot;
            };
            addSlot("nodeTileClassName", "", "SvTile View Class", null).setValidValuesClosure((/*instance*/) => {
                //return SvThemeResources.shared().activeTheme().themeClassNames();
                return SvTile.allSubclasses().map(aClass => aClass.svType());
            });

            //SvThemeResources.shared().activeTheme().newThemeClassOptions()
        }

        /**
         * @member {string|null} nodeThumbnailUrl
         * @category View
         */
        {
            const slot = this.newSlot("nodeThumbnailUrl", null);
            slot.setAllowsNullValue(true);
            slot.setSlotType("String");
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} nodeIsVertical
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeIsVertical", true);
            slot.setDuplicateOp("copyValue");
            slot.setCanInspect(true);
            slot.setLabel("is vertical");
            slot.setSlotType("Boolean");
            slot.setInspectorPath("Node/Viewable/Children Layout");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
        }

        /**
         * @member {string} nodeChildrenAlignment
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeChildrenAlignment", "flex-start");
            slot.setDuplicateOp("copyValue");
            slot.setCanInspect(true);
            slot.setLabel("alignment");
            slot.setSlotType("String");
            slot.setValidValues(["flex-start", "center", "flex-end", "space-between", "space-around"]);
            slot.setInspectorPath("Node/Viewable/Children Layout");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} nodeTileIsSelectable
         * @category Interaction
         */
        {
            const slot = this.newSlot("nodeTileIsSelectable", true);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} nodeNavBorderHint
         * @category View
         */
        {
            const slot = this.newSlot("nodeNavBorderHint", true);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
         * @member {number} nodeMinTileHeight
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeMinTileHeight", 0);
            slot.setDuplicateOp("copyValue");
            slot.setShouldStoreSlot(true);
            slot.setInspectorPath("Node/Viewable/Style");
            slot.setSlotType("Number");
            slot.setSyncsToView(true);
        }

        /**
         * @member {number} nodeMinTileWidth
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeMinTileWidth", 0);
            slot.setDuplicateOp("copyValue");
            slot.setShouldStoreSlot(true);
            slot.setInspectorPath("Node/Viewable/Style");
            slot.setSlotType("Number");
            slot.setSyncsToView(true);
        }

        /**
         * @member {number} nodeChildrenTileWidth - the width THIS node's
         * child tiles take along a HORIZONTAL row (a tab bar, a breadcrumb),
         * as a minimum: each tile is at least this wide and still grows for a
         * long label. 0 (default) = auto-fit, each tile as wide as its own
         * content — adaptive, and the right default.
         *
         * The main-axis twin of nodeMinTileHeight, which a horizontal row
         * already reads off the PARENT for its tiles' height. Deliberately
         * NOT nodeMinTileWidth: that slot already means "the width of my
         * column when I am the column" (SvNavView reads it), and one slot
         * carrying both meanings is the trap nodeMinTileHeight fell into.
         * Ignored in vertical columns, where a tile spans its column.
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeChildrenTileWidth", 0);
            slot.setDuplicateOp("copyValue");
            slot.setShouldStoreSlot(true);
            slot.setInspectorPath("Node/Viewable/Style");
            slot.setSlotType("Number");
            slot.setSyncsToView(true);
        }

        /**
         * @member {string|null} nodeTileSurfaceName - the name of the SURFACE
         * this node's own tile sits on, looked up in the theme. null (default)
         * = transparent, so the tile shows whatever its container paints.
         *
         * A name, never a color: the node says "notice", the theme decides what
         * that looks like in each palette, so light/dark and a theme swap need
         * no model change. Resolves to var(--sv-surface-<name>).
         *
         * This exists so varying a tile's look by node does NOT require a tile
         * subclass — a custom view class breaks the naked-objects derivation
         * (it stops following the theme and has to be maintained per context),
         * so it is the last resort, and a hint like this is the first.
         * @category Style
         */
        {
            const slot = this.newSlot("nodeTileSurfaceName", null);
            slot.setDuplicateOp("copyValue");
            slot.setShouldStoreSlot(false); // a hint, not data: classes set it in init; never stamped onto records
            slot.setInspectorPath("Node/Viewable/Style");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setSyncsToView(true);
        }

        /**
         * @member {string|null} nodeContainerSurfaceName - the name of the
         * surface the CONTAINER showing this node's children sits on, looked up
         * in the theme. null (default) = transparent.
         *
         * The container's twin of nodeTileSurfaceName, and deliberately
         * separate: one names the look of this node AS A ROW in its parent's
         * list, the other the look of the panel that displays it. Collapsing
         * them into one slot is the trap nodeMinTileHeight fell into.
         *
         * Because tiles and the breadcrumb bar are transparent by default, this
         * one name colors a whole region — every tile inside inherits it by
         * simply not painting. That is how two instances of the SAME view class
         * (the app's breadcrumbs and the companion's) end up different colors
         * without a subclass of either.
         * @category Style
         */
        {
            const slot = this.newSlot("nodeContainerSurfaceName", null);
            slot.setDuplicateOp("copyValue");
            slot.setShouldStoreSlot(false); // a hint, not data: classes set it in init; never stamped onto records
            slot.setInspectorPath("Node/Viewable/Style");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} acceptsFileDrop
         * @category Interaction
         */
        {
            const slot = this.newSlot("acceptsFileDrop", false);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
         * @member {string|null} nodeInputFieldMethod
         * @category View
         */
        {
            const slot = this.newSlot("nodeInputFieldMethod", null);
            slot.setAllowsNullValue(true);
            slot.setSlotType("String");
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} nodeFillsRemainingWidth
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeFillsRemainingWidth", false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Boolean");
            slot.setLabel("fills remaining");
            slot.setCanEditInspection(false);
            slot.setCanInspect(false);
            slot.setInspectorPath("Node/Viewable/Children Layout");
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} nodeCanEditTileHeight
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeCanEditTileHeight", false);
            slot.setDuplicateOp("copyValue"); // TODO: change to NavHeight
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
         * @member {boolean} nodeCanEditColumnWidth
         * @category Layout
         */
        {
            const slot = this.newSlot("nodeCanEditColumnWidth", false);
            slot.setDuplicateOp("copyValue"); // TODO: change to NavWidth
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

    }

    initPrototype () {
    }

    /**
     * @description Finalizes the initialization of the node.
     * @category Initialization
     */
    finalInit () {
        super.finalInit();
        if (this.nodeChildrenAlignment() === "Start") {
            this.setNodeChildrenAlignment("flex-start");
        }
        // The 80px default, applied ONLY when nothing has chosen a height.
        // This used to stamp unconditionally, which silently overwrote any
        // value a class declared in initPrototype (where every other style
        // hint is declared) — the hint could only be set from a subclass's
        // own finalInit, and nobody could tell why. 0 is the slot default,
        // i.e. "nobody chose"; a deliberate -1/other value is left alone.
        if (this.nodeMinTileHeight() === 0) {
            this.setNodeMinTileHeight(80);
        }
    }

    /**
     * @description Optional breadcrumb-collapse hint. When a node returns a
     * non-null string, the breadcrumb bar replaces the WHOLE path with that
     * single title plus a back arrow (both navigate one level up) while this
     * node is the current one. Must be a method override returning a value
     * (like nodeMinTileHeight), not a stored slot.
     * @returns {String|null} The collapsed title, or null for the normal path.
     * @category Layout
     */
    nodeCollapsedBreadcrumbTitle () {
        return null;
    }

    /**
     * @description Optional divider hint: whether the breadcrumb bar draws
     * the line under itself while this node is on the selected path. A node
     * whose own content begins with a ruled row (anchored tabs, say) answers
     * false, so two lines do not sit one above the other. Must be a method
     * override returning a value, not a stored slot.
     * @returns {Boolean}
     * @category Layout
     */
    nodeWantsBreadCrumbsDivider () {
        return true;
    }

    /**
     * @description Optional header-items hint: nodes the breadcrumb bar
     * shows, in a row at its right end, while this node is on the selected
     * path. The bar collects them from every node on the path, the root's
     * first, so the root node supplies items shown everywhere and a deeper
     * node adds its own while it is open. Each item shows its title; one
     * with a nodeLinkUrl opens that url when clicked. Must be a method
     * override returning a value, not a stored slot.
     * @returns {Array<SvNode>|null} The items, or null for none.
     * @category Layout
     */
    nodeHeaderItems () {
        return null;
    }

    /**
     * @description Optional link hint: the url a view opens when this node
     * is clicked as a link (a header item, see nodeHeaderItems). The view
     * passes the selected path, so the url can describe where the user is
     * without the node asking the UI.
     * @param {Array<SvNode>} pathNodes The selected path, root first.
     * @returns {String|null} The url, or null when the node is not a link.
     * @category Layout
     */
    nodeLinkUrl (/*pathNodes*/) {
        return null;
    }

    /**
     * @description Optional reading-measure hint: a CSS length (e.g. "68ch",
     * or a var() so themes can tune it) that this node's nav column centers
     * its content within (see SvNavView.syncContentMaxWidth). Null means
     * full-width content (the default). Must be a method override returning
     * a value, not a stored slot.
     * @returns {String|null} The content max width, or null.
     * @category Layout
     */
    nodeContentMaxWidth () {
        return null;
    }

    /**
     * @description Whether this node's scroll column should show a scrollbar.
     *
     * Opt-in per node, in the nodeContentMaxWidth idiom: a method returning a value,
     * never a stored slot (see the nodeMinTileHeight landmine — a stored hint gets
     * stamped onto every node and is then impossible to take back).
     *
     * The app hides webkit scrollbars globally, which suits a column browser but not
     * a long reading surface, where a scrollable region with no scroll affordance
     * reads as a defect. A node that IS a reading surface says so here.
     * @returns {Boolean}
     * @category Layout
     */
    nodeShowsScrollbar () {
        return false;
    }

    /**
     * @description Whether a stick-to-bottom scroll of this node's subviews
     * (a chat) follows them as they grow, or holds still and lets the reader
     * scroll. A method, like nodeShowsScrollbar; a chat whose replies are
     * narrated says yes.
     * @returns {Boolean}
     * @category Layout
     */
    subviewsScrollFollowsGrowth () {
        return false;
    }

    /**
     * @description Whether something in this node's subviews is being
     * revealed right now (a chat's reply shown as it is spoken). A tap on
     * content holds a following view until the next reveal starts.
     * @returns {Boolean}
     * @category Layout
     */
    subviewsScrollIsRevealing () {
        return false;
    }

    /**
     * @description A number that changes when a reply in this node's
     * subviews finishes or is shown whole (a chat's response completing, or
     * its disclosure ending): a tap's hold on a following view ends then.
     * @returns {Number}
     * @category Layout
     */
    subviewsScrollReplyMark () {
        return 0;
    }

    /**
     * @description The subnode that shows aSubnode in the views: itself,
     * unless the node replaced it with another (a chat swaps a guest's local
     * copy of a message for the host's).
     * @param {SvNode} aSubnode
     * @returns {SvNode}
     * @category Layout
     */
    subnodeShowing (aSubnode) {
        return aSubnode;
    }

    /**
     * @description Whether a tap on this node's image (an image well) opens it
     * fitted to the window, in a temporary view a second tap closes
     * (SvImageZoomView). Opt-in, in the nodeShowsScrollbar idiom: a method
     * returning a value, never a stored slot.
     * @returns {Boolean}
     * @category Layout
     */
    nodeImageZoomsOnTap () {
        return false;
    }

    /**
     * @description Whether this node presents its subnodes as anchored tabs
     * (Plans/Anchor Tabs): one row of tabs where every open tab heads its own
     * pane, side by side, and the available width decides how many are open
     * — ordinary tabs on a phone, several panes on a wide screen. Read by the
     * generic stack view (SvStackView_anchoredTabs); a role, not a layout.
     * Opt-in per node, in the nodeShowsScrollbar idiom.
     * @returns {Boolean}
     * @category Layout
     */
    nodeSubnodesAreAnchoredTabs () {
        return false;
    }

    /**
     * @description How this node's subnodes are laid out (Plans/Inline
     * Navigation): "column" — one level per column, choosing a tile opens
     * the next (the default); "inline" — the next levels shown in place as
     * a responsive document of sections; "grid" — the subnodes as cells
     * that wrap at the column's edge, a gallery (Plans/Tile Container
     * Views; nodeChildrenTileWidth is the narrowest cell). A role, read by
     * the generic tiles view (SvTilesView_inline, SvTilesView_grid). Anchored tabs keep their own hint for now.
     * @returns {String}
     * @category Layout
     */
    nodeChildrenLayout () {
        return "column";
    }

    /**
     * @description Under a "grid" layout: how many cells a row holds (Plans/
     * Calendar Views). 0 (the default): as many as fit, each at least
     * nodeChildrenTileWidth wide. A positive number: exactly that many, of
     * equal width — a row length that means something (a week's days, a
     * keypad). A role, read by SvTilesView_grid; a view may decline it.
     * @returns {Number}
     * @category Layout
     */
    nodeChildrenGridColumnCount () {
        return 0;
    }

    /**
     * @description Whether this node is shown as a label among choices and
     * cannot itself be chosen (a weekday name above a month's days, a blank
     * before the 1st). Its tile is not selectable, and a grid's arrow keys
     * do not land on it.
     * @returns {Boolean}
     * @category Layout
     */
    nodeIsLabelOnly () {
        return false;
    }

    /**
     * @description As a cell of a grid with a fixed column count: whether it
     * fills the rest of its row (a "Last day" after the 31st). Ignored where
     * the row length is not fixed.
     * @returns {Boolean}
     * @category Layout
     */
    nodeSpansGridRow () {
        return false;
    }

    /**
     * @description Under an inline node: whether this node, when it has
     * subnodes, is shown in place as a section (true, the default) or stays
     * a tile (false — a heavy subtree, like a long list).
     * @returns {Boolean}
     * @category Layout
     */
    nodeIsInlined () {
        return true;
    }

    /**
     * @description For an inline node: how many levels below it are shown
     * in place. 1: its subnodes are sections of rows; 2: those sections may
     * hold sections of their own (a section's groups).
     * @returns {Number}
     * @category Layout
     */
    nodeInlineDepth () {
        return 1;
    }

    /**
     * @description As a section of an inline document: whether it spans
     * every column (a status strip, a header) instead of flowing in one.
     * @returns {Boolean}
     * @category Layout
     */
    nodeSpansInlineColumns () {
        return false;
    }

    /**
     * @description As a section of an inline document: a short note shown
     * at the right of its heading ("3 of 4 left"), as a row shows its note
     * at the right of its title. None by default.
     * @returns {String|null}
     * @category Layout
     */
    nodeInlineHeadingNote () {
        return null;
    }

    /**
     * @description As a section of an inline document: whether its heading
     * folds it away to just the heading (and the heading's note), and how it
     * starts. null: it does not fold (the default); "open": it folds and
     * starts open; "closed": it folds and starts folded. Which sections are
     * folded after that is view state, kept by the section's view.
     * @returns {String|null}
     * @category Layout
     */
    nodeInlineCollapse () {
        return null;
    }

    /**
     * @description For an inline node: the most columns its sections flow
     * into. Past that, the columns widen to fill the width rather than
     * adding a column the sections cannot fill.
     * @returns {Number}
     * @category Layout
     */
    nodeInlineMaxColumns () {
        return 3;
    }

    /**
     * @description For an inline node: how its sections flow. "columns" (the
     * default) — down each column in turn, densely packed, newspaper order;
     * "rows" — left to right, then the next row, each section keeping its
     * place as others grow (a row is as tall as its tallest section).
     * @returns {String}
     * @category Layout
     */
    nodeInlineFlow () {
        return "columns";
    }

    /**
     * @description Whether this node's subtitle is HTML (a sentence with an
     * inline icon, say) rather than plain text. The node is responsible for
     * escaping anything it didn't write.
     * @returns {Boolean}
     * @category Layout
     */
    nodeSubtitleIsHtml () {
        return false;
    }

    /**
     * @description The node whose subnodes this node's column shows: this
     * node itself, by default. A node may present another in its place — a
     * character presents its sheet, a readable document built from it — while
     * it stays the node on the navigation path.
     * @returns {SvNode}
     * @category Layout
     */
    nodePresentedNode () {
        return this;
    }

    /**
     * @description Whether this node is a collection with nothing in it. An
     * inline document leaves such rows out ("Cantrips: None" is noise in a
     * sheet); a column still lists them, so they can be opened and filled.
     * @returns {Boolean}
     * @category Layout
     */
    nodeIsEmptyCollection () {
        return false;
    }

    /**
     * @description How strongly this node's tile reads among its siblings: null
     * (as usual) or "muted" — there, but not available now (a spell with no
     * slot left to cast it). A role, not a look: the theme says how a muted
     * tile reads (--sv-tile-muted-opacity).
     * @returns {String|null}
     * @category Layout
     */
    nodeTileEmphasis () {
        return null;
    }

    /**
     * @description How this node's tile lays out its parts in an inline
     * document: null (title, then its note at the right) or a role —
     * "stat" (a small label, the value large, the subtitle in italic words
     * beneath; the stats in one group lay out as a two-column grid, and a stat
     * that spans columns (nodeSpansInlineColumns) takes a whole line), "lede" (the subtitle
     * as a paragraph, no title), "quote" (the subtitle in italic beside a
     * rule), "figure" (an image, whole, in a thin frame)
     * or "kicker" (the title as a small-caps line). Anywhere, not only
     * in an inline document: "status" (a large title beside a filled
     * diamond mark, the subtitle in italic beneath) and "pendingStatus" (the
     * same, the mark dashed and breathing — something under way), and
     * "roster" (a member of a list of people: a diamond mark, the name, the
     * note in small capitals at its right, the subtitle in italic beneath,
     * then the tile's meter if it has one). Roles, not looks:
     * the theme sets the sizes.
     * @returns {String|null}
     * @category Layout
     */
    nodeTileLayout () {
        return null;
    }

    /**
     * @description A tile's meter, as a fraction from 0 to 1 (a stat's
     * health), drawn as a thin bar under its value; null for none.
     * @returns {Number|null}
     * @category Layout
     */
    nodeTileMeterFraction () {
        return null;
    }

    /**
     * @description For an inline section: a line under its heading, in
     * italic (a display heading's tagline); null for none.
     * @returns {String|null}
     * @category Layout
     */
    nodeInlineHeadingSubtitle () {
        return null;
    }

    /**
     * @description For an inline section: the role of its heading — null (a
     * section heading) or "display" (a document's title: large, its note on
     * the line beneath, and on a wide pane an image row beside the others).
     * @returns {String|null}
     * @category Layout
     */
    nodeInlineHeadingRole () {
        return null;
    }

    /**
     * @description As an anchored tab: whether this node would like its pane
     * kept open — "pinned", "open" (open when there is room, unpinned) or null
     * (no opinion). A suggestion: the player's own pin or unpin of the tab
     * wins (SvAnchoredTabsLayout).
     * @returns {String|null}
     * @category Layout
     */
    nodeTabPinPreference () {
        return null;
    }

    /**
     * @description As an anchored tab: the group of tabs this one is an
     * alternative to (any string; null for none). Tabs in a group share one
     * place: opening one closes the other, and a pin moves with it
     * (SvAnchoredTabsLayout). E.g. two views of the same content.
     * @returns {String|null}
     * @category Layout
     */
    nodeAnchoredTabGroup () {
        return null;
    }

    /**
     * @description As an anchored tab: the key that names this tab across
     * reloads and devices' saved pins — stable and unique among its siblings.
     * Default: the title (a tab's label is what the player pinned).
     * @returns {String}
     * @category Layout
     */
    nodeAnchoredTabKey () {
        return String(this.title());
    }

    /**
     * @description As an anchored-tabs node: which subnodes are its tabs, in
     * subnode order. Default: all of them. A node whose subnodes include
     * machinery that is never a tab (hidden bookkeeping) names its tabs, so
     * that machinery is not even an unavailable tab — and cannot collide
     * with a tab's key.
     * @returns {Array<SvNode>}
     * @category Layout
     */
    nodeAnchoredTabNodes () {
        return this.subnodes().slice();
    }

    /**
     * @description As an anchored-tabs node: whether it wants the whole
     * window while it is shown — the columns to its left fold away and the
     * breadcrumbs collapse to a back arrow and its title (a game session, as
     * in the prototype). Default: only the room its tabs need.
     * @returns {Boolean}
     * @category Layout
     */
    nodeWantsFullWidth () {
        return false;
    }

    /**
     * @description As an anchored tab: how many things in it the player has
     * not seen (a count, or 1 for "something changed"); 0 means nothing new.
     * The tab shows a dot while it is closed. The count is the model's to
     * keep; seeing is the view's to decide (noteContentSeen).
     * @returns {Number}
     * @category Layout
     */
    nodeUnseenCount () {
        return 0;
    }

    /**
     * @description Action the view calls when this tab's pane is open on
     * screen: the player has now seen its content. Default: nothing to clear.
     * @returns {SvViewableNode}
     * @category Layout
     */
    noteContentSeen () {
        return this;
    }

    /**
     * @description Returns the node orientation.
     * @returns {string} The node orientation.
     * @category Layout
     */
    nodeOrientation () {
        return this.nodeIsVertical() ? "right" : "down";
    }

    /**
     * @description Returns the node view class.
     * @returns {Object} The node view class.
     * @category View
     */
    nodeViewClass () {
        const name = this.nodeViewClassName();
        if (name) {
            const proto = Object.getClassNamed(name);
            if (proto) {
                return proto;
            }
            console.warn("no class found for nodeViewClassName:'" + name + "'");
        }

	  	return this.firstAncestorClassWithPostfix("View");
    }

    /**
     * @description Returns the node tile class.
     * @returns {Object} The node tile class.
     * @category View
     */
    nodeTileClass () {
        // This is used (instead of nodeViewClass) by SvTilesView to
        // get it's subnode's views. Other views (typically) use nodeViewClass.
        const name = this.nodeTileClassName();

        if (name) {
            const proto = Object.getClassNamed(name);
            if (proto) {
                return proto;
            }
            console.warn("no class found for nodeTileClassName:'" + name + "'");
        }

	  	return this.firstAncestorClassWithPostfix("Tile");
    }

    /**
     * @description Handles the browser drop chunk event.
     * @param {Object} dataChunk - The data chunk object.
     * @category Interaction
     */
    onBrowserDropChunk (dataChunk) {
        const mimeType = dataChunk.mimeType();
        const subnodeClasses = this.subnodeClasses();
        const canOpenNodes = subnodeClasses.select((aClass) => aClass.canOpenMimeType(mimeType));
        //const canOpenNodes = SvNode.allSubclasses().select((aClass) => aClass.canOpenMimeType(mimeType));
        const okTypes = this.acceptedSubnodeTypes(); // did we already check when accepting drop?
        const canUseNodes = canOpenNodes; /// canOpenNodes.select(nodeType => okTypes.contains(nodeType))

        if (canUseNodes.length) {

            //if (canUseNodes.length === 1) {
            const match = canUseNodes.first();
            const newNode = match.openMimeChunk(dataChunk);

            if (okTypes.contains(newNode.svType())) {
                this.addSubnode(newNode);
            } else {
                SvWindowErrorPanel.shared().showPanelWithInfo({ message: "Cannot add node of type: " + newNode.svType() });
            }
            //if (this.acceptsAddingSubnode(match)) {
            //    this.addSubnode(match);
            //}
            //} else {
            // TODO: add CreatorNode with those types and
            // hook to instantiate from mime data
            //}
        } else {
            console.log(this.svTypeId() + ".onBrowserDropChunk: no matching subnode class found for mime type:", mimeType);
        }
    }

    /**
     * @description Handles the slot update event.
     * @param {Object} aSlot - The updated slot.
     * @param {*} oldValue - The old value of the slot.
     * @param {*} newValue - The new value of the slot.
     * @category Event
     */
    didUpdateSlot (aSlot, oldValue, newValue) {
        super.didUpdateSlot(aSlot, oldValue, newValue);

        if (aSlot.syncsToView()) {
            this.scheduleSyncToView(aSlot.name());
        }
    }

    /**
     * @description Schedules a sync to view for the given slot name.
     * @param {string} slotName - The name of the slot to sync.
     * @returns {SvViewableNode} The current instance.
     * @category View
     */
    scheduleSyncToView (slotName) {
        this.didUpdateNodeIfInitialized(this, slotName);
        return this;
    }

    /**
     * @description Prepares the node to sync to view.
     * @category View
     */
    prepareToSyncToView () {
        this.prepareToAccess();
    }

    /**
     * @description Handles the node becoming visible event.
     * @returns {SvViewableNode} The current instance.
     * @category View
     */
    nodeBecameVisible () {
	    return this;
    }

    /**
     * @description Handles the request for selection of a descendant node.
     * @returns {boolean} Always returns false to allow propagation up the parentNode line.
     * @category Interaction
     */
    onRequestSelectionOfDecendantNode () {
        return false; // allow propogation up the parentNode line
    }

    /**
     * @description Handles the request for selection of the current node.
     * @returns {SvViewableNode} The current instance.
     * @category Interaction
     */
    onRequestSelectionOfNode () {
        this.tellFirstRespondingParentNode("onRequestSelectionOfDecendantNode", this);
        return this;
    }

    /**
     * @description Handles the tap event on the node.
     * @returns {SvViewableNode} The current instance.
     * @category Interaction
     */
    onTapOfNode () {
        this.tellFirstRespondingParentNode("onTapOfDecendantNode", this);
        return this;
    }

}.initThisClass());
