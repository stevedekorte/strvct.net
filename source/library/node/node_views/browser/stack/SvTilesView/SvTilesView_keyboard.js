"use strict";

/** * @module library.node.node_views.browser.stack.SvTilesView
 */

/** * @class SvTilesView_keyboard
 * @extends SvTilesView
 * @classdesc SvTilesView_keyboard class for handling keyboard controls and arrow navigation in SvTilesView


 */

(class SvTilesView_keyboard extends SvTilesView {

    // --- keyboard controls, arrow navigation ---

    /**
     * @description Checks if navigation is allowed
     * @returns {boolean} True if cursor navigation is allowed
     * @category Navigation
     */
    canNavigate () {
        if (this.isInlineLayout()) {
            return false; // an inline document scrolls; it has no tile cursor (version 1)
        }
        return this.allowsCursorNavigation();
        //return this.allowsCursorNavigation() && this.isActiveElement()
    }

    // --- controls ---

    /*
    onShiftDeleteKeyUp (event) {
        if (!this.canNavigate()) {
            return
        }

        this.deleteSelectedTiles()
        return false
    }
    */

    /**
     * @description Handles meta+backspace key down event
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onMetaBackspaceKeyDown (event) {
        console.log("meta backspace");
        this.onMetaDeleteKeyDown(event);
    }

    /**
     * @description Handles meta+delete key down event
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onMetaDeleteKeyDown (event) {
        console.log("meta delete");
        if (!this.canNavigate()) {
            return;
        }

        this.deleteSelectedTiles();
        event.stopPropagation();
        event.preventDefault();
    }

    /**
     * @description Handles meta key down event
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onMetaKeyDown (event) {
        // do we need to hook this to avoid meta being stolen by app?
        event.stopPropagation();
        event.preventDefault();
    }

    /**
     * @description Handles meta+d key down event to duplicate selected tiles
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onMeta_d_KeyDown (event) {
        console.log("duplicate selection down");
        this.duplicateSelectedTiles();
        event.stopPropagation();
        event.preventDefault();
    }

    /**
     * @description Handles meta+n key down event to add a new item if possible
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onMeta_n_KeyDown (event) {
        this.logDebug(this.svType() + " for " + this.node().title() + " onMeta_n_KeyDown");
        this.addIfPossible();
        event.stopPropagation();
        event.preventDefault();
    }

    /**
     * @description Handles shift+backspace key up event to delete the selected tile
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onShiftBackspaceKeyUp (event) {
        this.logDebug(this.svType() + " for " + this.node().title() + " onShiftBackspaceKeyUp");
        if (this.selectedTile()) {
            this.selectedTile().delete();
        }
        event.stopPropagation();
    }

    /**
     * @description Adds a new subnode if possible
     * @category Node
     */
    addIfPossible () {
        const node = this.node();

        if (node.offersUserEdit(node.nodeCanAddSubnode())) { // folds in the editability cascade
            const newNode = node.add();
            if (newNode) {
                this.syncFromNode();
                const newSubview = this.subviewForNode(newNode);
                newSubview.justTap();
            }
        }
    }

    // --- duplicate ---

    /**
     * @description Handles alternate+d key up event to duplicate the selected tile
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onAlternate_d_KeyUp (/*event*/) {
        //this.logDebug(" onMetaLeft_d_KeyUp")
        this.duplicateSelectedTile();
        return false; // stop propogation
    }

    // select all

    /**
     * @description Handles meta+a key down event to select all tiles
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onMeta_a_KeyDown (event) {
        if (this.isEditingTextEvent(event)) {
            return; // select-all inside the text being edited, not every tile
        }
        this.selectAllTiles();
        event.stopPropagation();
        event.preventDefault();
    }

    /**
     * @description Whether a key event comes from text being edited (a
     * content-editable value, an input), which owns its own keys.
     * @param {Event} event
     * @returns {Boolean}
     * @category Keyboard
     */
    isEditingTextEvent (event) {
        const target = event && event.target;
        return !!(target && (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA"));
    }


    /**
     * @description Handles control+c key up event (currently empty)
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onControl_c_KeyUp (/*event*/) {
        // copy?
    }

    /**
     * @description Handles control+p key up event (currently empty)
     * @param {Event} event - The keyboard event
     * @category Keyboard
     */
    onControl_p_KeyUp (/*event*/) {
        // paste?
    }

    // --- shift arrow keys ---

    // --- Alternate arrow keys ---

    /**
     * @description Handles alternate+up arrow key down event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onAlternateUpArrowKeyDown (/*event*/) { // why down and not up?
        if (!this.canNavigate()) {
            return;
        }

        if (this.isVertical()) {
            this.selectFirstTile();
        }
        return false;
    }

    /**
     * @description Handles alternate+down arrow key down event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onAlternateDownArrowKeyDown (/*event*/) { // why down and not up?
        if (!this.canNavigate()) {
            return;
        }

        if (this.isVertical()) {
            this.selectLastTile();
        }
        return false;
    }

    /**
     * @description Handles alternate+left arrow key down event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onAlternateLeftArrowKeyDown (/*event*/) { // why down and not up?
        if (!this.canNavigate()) {
            return;
        }

        if (this.isVertical()) {
            this.moveLeft(); // jump out to the previous column, like Escape (Option is the jump key: Option-Up/Down jump to the first/last tile)
        } else {
            this.selectFirstTile();
        }
        return false;
    }

    /**
     * @description Handles alternate+right arrow key down event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onAlternateRightArrowKeyDown (/*event*/) { // why down and not up?
        if (!this.canNavigate()) {
            return;
        }

        if (!this.isVertical()) {
            this.selectLastTile();
        }
        return false;
    }


    // --- normal arrow keys ---

    /**
     * @description Handles up arrow key down event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onUpArrowKeyDown (/*event*/) { // why down and not up?
        if (!this.canNavigate()) {
            return;
        }
        if (this.isGridLayout()) {
            this.moveGridRows(-1);
            return false;
        }

        if (this.isVertical()) {
            this.moveDown();
        } else {
            this.moveLeft();
        }
        return false;
    }

    /**
     * @description Handles down arrow key down event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onDownArrowKeyDown (/*event*/) { // why down and not up?
        if (!this.canNavigate()) {
            return;
        }
        if (this.isGridLayout()) {
            this.moveGridRows(1);
            return false;
        }

        if (this.isVertical()) {
            this.moveUp();
        } else {
            this.moveRight();
        }
        return false;
    }

    /**
     * @description Handles left arrow key up event
     * @param {Event} event - The keyboard event
     * @returns {SvTilesView_keyboard} This instance
     * @category Keyboard
     */
    onLeftArrowKeyUp (/*event*/) {
        if (!this.canNavigate()) {
            return this;
        }
        if (this.isGridLayout()) {
            return this.moveGridLeft();
        }
        if (this.isVertical()) {
            this.moveLeft();
        } else {
            this.moveDown();
        }
    }

    /**
     * @description Handles right arrow key up event
     * @param {Event} event - The keyboard event
     * @returns {SvTilesView_keyboard} This instance
     * @category Keyboard
     */
    onRightArrowKeyUp (/*event*/) {
        if (!this.canNavigate()) {
            return this;
        }
        if (this.isGridLayout()) {
            return this.moveGridRight();
        }

        if (this.isVertical()) {
            this.moveRight();
        } else {
            this.moveUp();
        }
    }

    // --- arrow moves ---

    /**
     * @description Moves selection to the left
     * @returns {SvTilesView_keyboard} This instance
     * @category Navigation
     */
    moveLeft () {
        const pc = this.previousItemSet();
        if (pc) {
            if (this.selectedTile()) {
                this.selectedTile().unselect();
            }

            const newSelectedTile = pc.selectedTile();
            newSelectedTile.setShouldShowFlash(true).updateSubviews();
            pc.didTapItem(newSelectedTile);
            this.selectPreviousColumn();


            pc.didChangeNavSelection();
        }
        return this;
    }

    /**
     * @description Moves selection to the right
     * @returns {SvTilesView_keyboard} This instance
     * @category Navigation
     */
    moveRight () {
        this.selectNextColumn();
        return this;
    }

    /**
     * @description Moves selection up
     * @returns {SvTilesView_keyboard} This instance
     * @category Navigation
     */
    moveUp () {
        this.selectNextTile();
        this.showSelected();
        return this;
    }

    /**
     * @description Moves selection down
     * @returns {SvTilesView_keyboard} This instance
     * @category Navigation
     */
    moveDown () {
        this.selectPreviousTile();
        this.showSelected();
        return this;
    }

    // --- escape ---

    /**
     * @description Handles escape key down event
     * @param {Event} event - The keyboard event
     * @returns {SvTilesView_keyboard} This instance
     * @category Keyboard
     */
    onEscapeKeyDown (/*event*/) {
        //this.setIsColumnInspecting(false)

        if (!this.canNavigate()) {
            return this;
        }

        this.moveLeft();
        //return true
    }

    // --- enter key begins tile editing ---

    /**
     * @description Handles enter key up event
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onEnterKeyUp (event) {
        if (!this.canNavigate()) {
            return this;
        }

        // carefull - if SvTile is registered fro keyboard,
        // this may cause onEnterKeyUp to be sent twice
        const tile = this.selectedTile();
        if (tile) {
            tile.onEnterKeyUp(event);
        }

        return false;
    }

    // --- keyboard controls, add and delete actions ---

    /**
     * @description Deletes a specific tile
     * @param {Object} aTile - The tile to delete
     * @returns {SvTilesView_keyboard} This instance
     * @category SvTile
     */
    deleteTile (aTile) {
        let sNode = aTile.node();
        // offersUserEdit folds in the editability cascade. The close button and
        // the slide gesture both go through SvTile.canDelete(), which already
        // does this; the keyboard path read the node's RAW canDelete() and so
        // deleted from read-only subtrees the other two refused.
        if (sNode && sNode.offersUserEdit(sNode.canDelete())) {
            sNode.performNodeAction("delete");
        }
        return this;
    }

    /**
     * @description Deletes all selected tiles
     * @category SvTile
     */
    deleteSelectedTiles () {
        this.selectedTiles().forEach(r => this.deleteTile(r));

        if (this.tiles().length === 0) {
            this.selectPreviousColumn();
        }
    }

    /**
     * @description Handles plus key up event to add a new item
     * @param {Event} event - The keyboard event
     * @returns {boolean} False to stop propagation
     * @category Keyboard
     */
    onPlusKeyUp (/*event*/) {
        if (!this.canNavigate()) {
            return;
        }

        const sNode = this.selectedNode();
        if (sNode && sNode.hasNodeAction("add")) {
            const newNode = sNode.performNodeAction("add");
            this.selectNextColumn();
            if (this.nextColumn()) {
                this.nextColumn().selectTileWithNode(newNode);
            }
        }
        return false;
    }

}.initThisCategory());
