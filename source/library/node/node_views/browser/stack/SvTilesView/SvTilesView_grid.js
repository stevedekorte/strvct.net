"use strict";

/**
 * @module library.node.node_views.browser.stack.SvTilesView
 */

/**
 * @class SvTilesView_grid
 * @extends SvTilesView
 * @classdesc The wrapping grid (Plans/Tile Container Views): a tiles view
 * whose node answers nodeChildrenLayout() "grid" lays its tiles out as cells
 * that wrap at the column's edge, as a gallery does.
 *
 * - Cells are CSS grid columns at least as wide as the node's
 *   nodeChildrenTileWidth (or defaultGridCellWidth), as many as fit. Nothing
 *   is measured to lay them out.
 * - A cell is the tile the child would have in a list, so selection,
 *   drill-in and theming carry over. A tile with a thumbnail shows it above
 *   its title, as wide as the cell.
 * - Arrow keys move in two dimensions: left and right along a row (left from
 *   a row's first cell goes back a column, as in a list), up and down by a
 *   row. The row length is read from the grid's computed columns when a key
 *   is pressed, before anything is written.
 * - Dragging a tile keeps the cells in the grid and moves a placeholder
 *   cell to where the tile would land (a list instead stacks its rows
 *   absolutely, which only works in one line).
 * - Its role stays "list": a set of things to open, not a spreadsheet (a
 *   node may name another with nodeChildrenAriaRole: options are a
 *   "listbox").
 * - A node may fix the row length with nodeChildrenGridColumnCount (Plans/
 *   Calendar Views): exactly that many equal columns, however wide the
 *   column. A cell whose node answers nodeSpansGridRow then fills the rest
 *   of its row, and a node answering nodeIsLabelOnly is a label the arrow
 *   keys pass over.
 * - Options in a grid (role "option") show their pick as the cell's look
 *   rather than a check mark.
 *
 * A grid in a column laid out downward (a horizontal row) is drawn as that
 * row; only a vertical column wraps.
 */
(class SvTilesView_grid extends SvTilesView {

    /**
     * @description Whether this view lays its tiles out as a wrapping grid:
     * its node asks for one and it is a vertical column (not a section of an
     * inline document, not a horizontal row).
     * @returns {Boolean}
     * @category Grid
     */
    isGridLayout () {
        const node = this.node();
        return !this.isInlineNested() && !!node && node.nodeChildrenLayout() === "grid" && this.isVertical() === true;
    }

    /**
     * @description The narrowest cell, in px, when the node hints none.
     * @returns {Number}
     * @category Grid
     */
    defaultGridCellWidth () {
        return 160;
    }

    /**
     * @description The narrowest cell, in px: the node's
     * nodeChildrenTileWidth, or the default.
     * @returns {Number}
     * @category Grid
     */
    gridCellWidth () {
        const hinted = this.node() ? this.node().nodeChildrenTileWidth() : 0;
        return hinted > 0 ? hinted : this.defaultGridCellWidth();
    }

    /**
     * @description The fixed number of cells a row holds, from the node's
     * nodeChildrenGridColumnCount; 0 when the row length is not fixed (as
     * many as fit).
     * @returns {Number}
     * @category Grid
     */
    gridColumnCountHint () {
        const node = this.node();
        const n = node ? node.nodeChildrenGridColumnCount() : 0;
        return (Type.isNumber(n) && n > 0) ? Math.floor(n) : 0;
    }

    /**
     * @description Applies or removes the grid look. Runs on every sync; the
     * writes are same-value skipped.
     * @returns {SvTilesView_grid}
     * @category Grid
     */
    syncGridLayout () {
        const isGrid = this.isGridLayout();
        SvTilesView.ensureGridCss();
        const fixedCount = isGrid ? this.gridColumnCountHint() : 0;
        this.element().classList.toggle("SvGridTiles", isGrid);
        this.element().classList.toggle("SvGridTilesFixed", fixedCount > 0);
        this.setCssProperty("--grid-cell-width", isGrid ? this.gridCellWidth() + "px" : null);
        this.setCssProperty("--grid-columns", fixedCount > 0 ? String(fixedCount) : null);
        return this;
    }

    /**
     * @description Places the cells that fill the rest of their row. Runs
     * after the tiles are synced; only in a grid with a fixed row length,
     * since every cell's column is then known from the cells before it
     * without measuring. Writes are same-value skipped.
     * @returns {SvTilesView_grid}
     * @category Grid
     */
    syncGridCells () {
        const count = this.isGridLayout() ? this.gridColumnCountHint() : 0;
        if (count === 0) {
            return this;
        }
        const spansList = this.gridSpansList();
        const places = this.gridPlacementsFor(spansList, count);
        this.tiles().forEach((tile, index) => {
            tile.setCssProperty("grid-column", this.gridCellColumnFor(places[index].col, count, spansList[index]));
            this.markGridEdges(tile, places[index], count);
        });
        return this;
    }

    /**
     * @description Marks a cell that lies on the grid's top, left or right
     * edge, so a ruled grid can draw its outer lines in their own color
     * (none, where the column's borders serve). Same-value writes are
     * skipped.
     * @param {SvTile} tile
     * @param {Object} place - from gridPlacementsFor
     * @param {Number} count - cells per row
     * @category Grid
     */
    markGridEdges (tile, place, count) {
        const edges = { "data-grid-top": place.row === 0, "data-grid-left": place.col === 0, "data-grid-right": place.lastCol === count - 1 };
        Object.entries(edges).forEach(([name, isOnEdge]) => {
            if (isOnEdge) {
                tile.setAttribute(name, "");
            } else {
                tile.removeAttribute(name);
            }
        });
    }

    /**
     * @description For each tile, whether it fills the rest of its row: only
     * where the row length is fixed (elsewhere no cell spans).
     * @returns {Array<Boolean>}
     * @category Grid
     */
    gridSpansList () {
        if (this.gridColumnCountHint() === 0) {
            return this.tiles().map(() => false);
        }
        return this.tiles().map(tile => {
            const node = tile.node();
            return !!(node && node.nodeSpansGridRow());
        });
    }

    /**
     * @description Where each cell sits, in reading order: its row, its
     * first column and its last. A cell that spans runs to the row's end,
     * so the next cell starts a new row; its index alone does not say where
     * it is.
     * @param {Array<Boolean>} spansList - per cell, whether it spans
     * @param {Number} count - cells per row
     * @returns {Array<Object>} { row, col, lastCol } per cell
     * @category Grid
     */
    gridPlacementsFor (spansList, count) {
        let row = 0;
        let col = 0;
        return spansList.map(spans => {
            const place = { row: row, col: col, lastCol: spans ? count - 1 : col };
            col = place.lastCol + 1;
            if (col >= count) {
                row++;
                col = 0;
            }
            return place;
        });
    }

    /**
     * @description Where each cell sits now (gridPlacementsFor). Measures
     * the column count, so call it only in a key handler, before writing.
     * @returns {Array<Object>}
     * @category Grid
     */
    gridPlacements () {
        return this.gridPlacementsFor(this.gridSpansList(), this.gridColumnCount());
    }

    /**
     * @description The grid-column of a cell: from its own column to the
     * row's end if it spans, else null (placed by the grid). CSS needs both
     * ends: an end of -1 alone just takes the last column.
     * @param {Number} col - the cell's column, from 0
     * @param {Number} count - cells per row
     * @param {Boolean} spans - whether it fills the rest of its row
     * @returns {String|null}
     * @category Grid
     */
    gridCellColumnFor (col, count, spans) {
        if (!spans || !(count > 0)) {
            return null;
        }
        return (col + 1) + " / -1";
    }

    /**
     * @description Whether the tile at an index shows a label rather than a
     * choice (its node answers nodeIsLabelOnly).
     * @param {Number} index
     * @returns {Boolean}
     * @category Grid
     */
    isLabelOnlyTileAt (index) {
        const tile = this.tiles()[index];
        const node = tile ? tile.node() : null;
        return !!(node && node.nodeIsLabelOnly());
    }

    /**
     * @static
     * @description Adds the grid's style sheet to the page, once. Its rules
     * are !important where they replace a tile's list styles, which tiles
     * write inline.
     * @category Grid
     */
    static ensureGridCss () {
        if (SvTilesView.hasAddedGridCss()) {
            return;
        }
        SvTilesView.setHasAddedGridCss(true);
        SvWebDocument.shared().addStyleSheetString(`
            .SvGridTiles {
                display: grid !important;
                grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--grid-cell-width)), 1fr));
                grid-auto-rows: min-content;
                align-content: start;
                gap: var(--sv-grid-gap);
            }
            /* a grid of choices (a picker) is ruled like a paper calendar:
               cells share 1px lines, with a margin around the whole. Each
               cell draws its right and bottom lines inside itself and its top
               and left lines just outside, onto its neighbor's inside line,
               so every line is 1px. The color is the theme's hairline unless
               it names a rule for these grids.
               The outer top, left and right lines (on cells syncGridCells
               marks as on those edges) take --sv-option-grid-edge-rule: a
               theme that sets it transparent and the margin to 0 lets the
               grid run into the column's own borders. */
            .SvGridTiles[role="listbox"] {
                gap: 0;
                padding: var(--sv-option-grid-margin, 6px) !important;
                box-sizing: border-box;
                --sv-grid-rule: var(--sv-option-grid-rule, var(--sv-hairline, rgba(128, 128, 128, 0.35)));
                --sv-grid-edge-rule: var(--sv-option-grid-edge-rule, var(--sv-grid-rule));
            }
            .SvGridTiles[role="listbox"] > [role="option"] {
                --sv-grid-line-top: var(--sv-grid-rule);
                --sv-grid-line-left: var(--sv-grid-rule);
                --sv-grid-line-right: var(--sv-grid-rule);
                box-shadow:
                    inset -1px 0 0 0 var(--sv-grid-line-right),
                    inset 0 -1px 0 0 var(--sv-grid-rule),
                    -1px 0 0 0 var(--sv-grid-line-left),
                    0 -1px 0 0 var(--sv-grid-line-top);
            }
            .SvGridTiles[role="listbox"] > [data-grid-top] {
                --sv-grid-line-top: var(--sv-grid-edge-rule);
            }
            .SvGridTiles[role="listbox"] > [data-grid-left] {
                --sv-grid-line-left: var(--sv-grid-edge-rule);
            }
            .SvGridTiles[role="listbox"] > [data-grid-right] {
                --sv-grid-line-right: var(--sv-grid-edge-rule);
            }
            /* a fixed row length: exactly that many equal columns */
            .SvGridTiles.SvGridTilesFixed {
                grid-template-columns: repeat(var(--grid-columns), minmax(0, 1fr));
            }
            .SvGridTiles > * {
                width: auto !important;
                min-width: 0 !important;
                max-width: none !important;
            }
            /* a cell's picture sits above its title, as wide as the cell */
            .SvGridTiles > * > .TileContentView {
                flex-direction: column !important;
                align-items: stretch !important;
            }
            .SvGridTiles > * > .TileContentView > :first-child {
                justify-content: stretch !important;
            }
            /* the title wraps rather than being cut short */
            .SvGridTiles > * > .TileContentView > :nth-child(2) > * {
                white-space: normal !important;
                text-overflow: clip !important;
                overflow-wrap: anywhere;
                width: auto !important;
            }
            /* the whole cell is what opens: no chevron under the title */
            .SvGridTiles > [data-nav-arrow] > .TileContentView > :nth-child(3) {
                display: none !important;
            }
            /* an option is a compact choice: its label centered, its pick shown
               as its look rather than a check mark */
            .SvGridTiles > [role="option"],
            .SvGridTiles > [role="option"] > .TileContentView {
                min-height: 0 !important;
            }
            .SvGridTiles > [role="option"] > .TileContentView {
                padding: 0.6em 0.25em !important;
            }
            .SvGridTiles > [role="option"] > .TileContentView > :nth-child(2) {
                align-items: center !important;
            }
            /* the title view sets text-align, min-width and a right padding
               inline; all three pull a short label left of the cell's center */
            .SvGridTiles > [role="option"] > .TileContentView > :nth-child(2) > * {
                padding-left: 0 !important;
                padding-right: 0 !important;
                min-width: 0 !important;
                text-align: center !important;
            }
            .SvGridTiles > [role="option"] > .TileContentView > :nth-child(3) {
                display: none !important;
            }
            .SvGridTiles > [role="option"][aria-selected="true"] {
                background-color: var(--sv-selection-active-bg) !important;
                color: var(--sv-text-selected, inherit) !important;
            }
            /* the outline means one thing: the keyboard cursor is here. The
               cursor's tile takes focus, and :focus-visible holds only when
               the keyboard moved it (arrow keys), not after a click or tap,
               so the outline follows the arrows onto every cell, the pick
               included, and a tap leaves none. A tile's selection would also
               fill the cursor with the pick's color (two cells looked
               picked), so that fill is removed here. */
            .SvGridTiles > [role="option"] > .TileContentView {
                background-color: transparent !important;
            }
            .SvGridTiles > [role="option"]:focus {
                outline: none;
            }
            .SvGridTiles > [role="option"]:focus-visible {
                outline: 1px solid var(--sv-focus-ring-color, currentColor) !important;
                outline-offset: -1px;
            }
            /* a label among choices: no surface, muted, not pressable */
            .SvGridTiles > [data-label-only] {
                background-color: transparent !important;
                opacity: var(--sv-tile-muted-opacity, 0.6);
                pointer-events: none;
            }
            .SvGridTiles .TileThumbnailView {
                width: 100% !important;
                min-width: 0 !important;
                max-width: none !important;
                height: auto !important;
                min-height: 0 !important;
                max-height: none !important;
                aspect-ratio: 1;
                margin: 0 0 0.75em 0 !important;
            }
        `);
    }

    // --- keys ---

    /**
     * @description How many cells a row of the grid holds now. Read from
     * the grid's computed columns, so call it only in a key handler, before
     * writing anything.
     * @returns {Number}
     * @category Grid
     */
    gridColumnCount () {
        const columns = this.getComputedCssProperty("grid-template-columns") || "";
        return Math.max(1, columns.split(" ").filter(s => s.length > 0).length);
    }

    /**
     * @description Selects the tile at an index, if there is one and it is
     * not a label, and shows it.
     * @param {Number} index
     * @returns {Boolean} whether a tile was selected
     * @category Grid
     */
    selectGridTileAt (index) {
        if (index < 0 || index >= this.tiles().length) {
            return false;
        }
        if (this.isLabelOnlyTileAt(index)) {
            return false; // a label is not a stop: stay put
        }
        this.setSelectedTileIndex(index);
        this.showSelected();
        return true;
    }

    /**
     * @description Selects the tile a number of cells away in reading order.
     * @param {Number} offset - cells forward (positive) or back (negative)
     * @returns {Boolean} whether a tile was selected
     * @category Grid
     */
    selectGridTileByOffset (offset) {
        if (this.selectedTileIndex() === -1) {
            return false;
        }
        return this.selectGridTileAt(this.selectedTileIndex() + offset);
    }

    /**
     * @description The cell on a row that covers a column, or -1 (no such
     * row, or the row ends before that column).
     * @param {Array<Object>} places - from gridPlacements
     * @param {Number} row
     * @param {Number} col
     * @returns {Number}
     * @category Grid
     */
    gridIndexAt (places, row, col) {
        return places.findIndex(place => place.row === row && place.col <= col && col <= place.lastCol);
    }

    /**
     * @description Up or down a row, to the cell covering the same column.
     * @param {Number} rows - 1 for down, -1 for up
     * @returns {SvTilesView_grid}
     * @category Grid
     */
    moveGridRows (rows) {
        if (this.selectedTileIndex() === -1) {
            this.selectNextTile(); // nothing selected: the first cell
            return this;
        }
        const places = this.gridPlacements();
        const here = places[this.selectedTileIndex()];
        this.selectGridTileAt(this.gridIndexAt(places, here.row + rows, here.col));
        return this;
    }

    /**
     * @description Whether left and right step through the cells in reading
     * order, wrapping between rows, as in a calendar: in a grid of choices
     * (a listbox), whose cells open no column of their own. Escape still
     * goes back a column from any cell.
     * @returns {Boolean}
     * @category Grid
     */
    gridWrapsRows () {
        return this.containerAriaRole() === "listbox";
    }

    /**
     * @description Left: the previous cell. From a row's first cell, back a
     * column, unless the grid wraps rows (then only from the first cell).
     * @returns {SvTilesView_grid}
     * @category Grid
     */
    moveGridLeft () {
        const index = this.selectedTileIndex();
        const isRowStart = index > 0 && !this.gridWrapsRows() && this.gridPlacements()[index].col === 0;
        if (index <= 0 || isRowStart) {
            this.moveLeft();
            return this;
        }
        this.selectGridTileByOffset(-1);
        return this;
    }

    /**
     * @description Right: the next cell. From a row's last cell, into the
     * column the selected cell opened, unless the grid wraps rows (then the
     * next row; the last cell stays).
     * @returns {SvTilesView_grid}
     * @category Grid
     */
    moveGridRight () {
        const index = this.selectedTileIndex();
        if (index === -1) {
            this.moveRight();
            return this;
        }
        if (this.gridWrapsRows()) {
            this.selectGridTileByOffset(1);
            return this;
        }
        if (index === this.tiles().length - 1) {
            this.moveRight();
            return this;
        }
        const place = this.gridPlacements()[index];
        const isRowEnd = place.lastCol >= this.gridColumnCount() - 1;
        if (isRowEnd || !this.selectGridTileByOffset(1)) {
            this.moveRight();
        }
        return this;
    }

    // --- dragging ---

    /**
     * @description Moves the drag placeholder to the cell a drop at the
     * pointer would take: after every cell that comes before the pointer in
     * reading order (a row above it, or to its left on its row). Reads every
     * cell's frame, then makes one write.
     * @param {SvDragView} dragView
     * @returns {SvTilesView_grid}
     * @category Grid
     */
    moveGridPlaceHolderFor (dragView) {
        const ph = this.tilePlaceHolder();
        const p = dragView.dropPoint();
        const cells = this.tiles().filter(tile => tile !== ph && !tile.isDisplayHidden());
        const before = cells.filter(tile => this.gridCellIsBefore(tile.frameInDocument(), p)).length;
        const index = before < cells.length ? this.indexOfSubview(cells[before]) : this.subviews().length;
        const current = this.indexOfSubview(ph);
        this.moveSubviewToIndex(ph, current < index ? index - 1 : index);
        return this;
    }

    /**
     * @description Whether a cell comes before a point in reading order.
     * @param {SvRectangle} frame - the cell's frame in the document
     * @param {SvPoint} p - a point in the document
     * @returns {Boolean}
     * @category Grid
     */
    gridCellIsBefore (frame, p) {
        if (frame.maxY() <= p.y()) {
            return true; // a row above
        }
        return frame.minY() <= p.y() && frame.minX() + frame.width() / 2 < p.x(); // on its row, left of it
    }

    /**
     * @description The index a drop lands at: the placeholder's place among
     * the tiles, which stay in the grid's order while dragging.
     * @returns {Number}
     * @category Grid
     */
    indexOfGridPlaceHolder () {
        return this.tiles().indexOf(this.tilePlaceHolder());
    }

}.initThisCategory());
