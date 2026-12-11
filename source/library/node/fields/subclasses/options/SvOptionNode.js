/**
 * @module library.node.fields.subclasses.options
 */

"use strict";

/**
 * @class SvOptionNode
 * @extends SvStorableNode
 * @classdesc A single option from a set of options choices.
 */
(class SvOptionNode extends SvStorableNode {

    /**
     * @description Initializes the prototype slots for the SvOptionNode.
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {string} label - The title of the option.
         * @category Data
         */
        {
            const slot = this.newSlot("label", "Option Title");
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("String");
        }
        /**
         * @member {Object} value - The value associated with the option.
         * @category Data
         */
        {
            const slot = this.newSlot("value", null);
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Object");
        }
        /**
         * @member {boolean} isPicked - Indicates whether the option is selected.
         * @category State
         */
        {
            const slot = this.newSlot("isPicked", false);
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Boolean");
        }

        {
            const slot = this.newSlot("node", null);
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("SvNode");
        }

        /**
         * @member {boolean} isLabelOnly - from the item's isLabelOnly: shown
         * as a label among the options (a weekday name above a month's days),
         * never picked. Set from the item on each build, so not stored.
         */
        {
            const slot = this.newSlot("isLabelOnly", false);
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Boolean");
        }

        /**
         * @member {boolean} spansGridRow - from the item's spansGridRow: in a
         * grid with a fixed row length, the cell fills the rest of its row.
         * Set from the item on each build, so not stored.
         */
        {
            const slot = this.newSlot("spansGridRow", false);
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("Boolean");
        }
    }

    /**
     * @description Initializes the prototype of the SvOptionNode.
     * @category Initialization
     */
    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
        this.setNodeCanReorderSubnodes(false);
        this.setCanDelete(true);
        this.setNodeCanEditTitle(true);
        // Option tiles are terminal — tapping selects, doesn't drill in.
        this.setNodeCanNavInto(false);
    }

    /**
     * @description Returns a debug type identifier for the node.
     * @returns {string} The debug type identifier.
     * @category Debugging
     */
    /**
     * @description A label among the options is shown as a label (Plans/
     * Calendar Views).
     * @returns {Boolean}
     */
    nodeIsLabelOnly () {
        return this.isLabelOnly();
    }

    /**
     * @description Fills the rest of its row in a grid with a fixed row length.
     * @returns {Boolean}
     */
    nodeSpansGridRow () {
        return this.spansGridRow();
    }

    svDebugId () {
        return this.svTypeId() + "_'" + this.label() + "'";
    }

    /**
     * @description Sets the isPicked property without triggering side effects.
     * @param {boolean} aBool - The boolean value to set.
     * @returns {SvOptionNode} The current instance.
     * @category State
     */
    justSetIsPicked (aBool) {
        assert(Type.isBoolean(aBool));
        this._isPicked = aBool;
        return this;
    }

    /**
     * @description Retrieves the parent SvOptionsNode.
     * @returns {SvOptionsNode|null} The parent SvOptionsNode or null if not found.
     * @category Hierarchy
     */
    optionsNode () {
        return this.firstParentChainNodeOfClass(SvOptionsNode);
    }

    /**
     * @description Handles the update of the isPicked slot.
     * @param {boolean} oldValue - The previous value of isPicked.
     * @param {boolean} newValue - The new value of isPicked.
     * @category State
     */
    didUpdateSlotIsPicked (/*oldValue, newValue*/) {
        const optionsNode = this.optionsNode();
        if (optionsNode) {
            optionsNode.didToggleOption(this);
            this.didUpdateNodeIfInitialized();
        } else {
            // if this is called, the stack views might not have properly synced
            // after the OptionsNode removed it's subnodes
            console.log(this.logPrefix(), "parent: ", this.parentNode().title());
            console.log(this.logPrefix(), "grand parent: ", this.parentNode().parentNode().title());
            console.log(this.logPrefix(), "great grand parent: ", this.parentNode().parentNode().parentNode().title());
            const result = this.firstParentChainNodeOfClass(SvOptionsNode);
            console.log(this.logPrefix(), "result: ", result.title());
            throw new Error("missing SvOptionsNode");
        }
    }

    /**
     * @description Toggles the isPicked state of the option.
     * @returns {SvOptionNode} The current instance.
     * @category State
     */
    toggle () {
        // The OptionNodeTile knows to call this
        if (this.isLabelOnly()) {
            return this; // a label among the options is never picked
        }
        if (!this.effectiveUserEditability()) {
            // A read-only subtree must not accept a new pick. The picker stays
            // navigable and still SHOWS which value is set — it just cannot
            // change it. Gating the USER path here rather than setIsPicked
            // keeps the programmatic path intact: syncFromTarget uses it to
            // display the target's current value, and that must still work in
            // a read-only subtree. See docs/Plans/Editability Cascade.
            return this;
        }
        const options = this.optionsNode();
        if (this.isPicked() && options && !options.allowsMultiplePicks()) {
            return this; // a single pick is changed by picking another (or "No selection"), never cleared by a second click
        }
        this.setIsPicked(!this.isPicked());
        return this;
    }

    /**
     * @description Returns the translated value for the named slot, respecting
     * the parent options node's source slot shouldTranslate annotation.
     * This prevents option labels from being translated when the owning
     * slot has shouldTranslate(false) (e.g., a language picker).
     * @param {String} slotName - The name of the slot.
     * @returns {*} The translated or raw slot value.
     * @category i18n
     */
    translatedValueOfSlotNamed (slotName) {
        const optionsNode = this.optionsNode();
        if (optionsNode) {
            const target = optionsNode.target();
            const valueMethod = optionsNode.valueMethod();
            if (target && valueMethod) {
                const sourceSlot = target.thisPrototype().slotNamed(valueMethod);
                if (sourceSlot && !sourceSlot.shouldTranslate()) {
                    return this[slotName].call(this);
                }
            }
        }
        return super.translatedValueOfSlotNamed(slotName);
    }

    /**
     * @description Sets the title (label) of the option.
     * @param {string} aString - The new title.
     * @returns {SvOptionNode} The current instance.
     * @category Data
     */
    setTitle (aString) {
        this.setLabel(aString);
        return this;
    }

    /**
     * @description Retrieves the title (label) of the option.
     * @returns {string} The title of the option.
     * @category Data
     */
    title () {
        return this.label();
    }

    /**
     * @description Retrieves the value of the option.
     * @returns {string} The title of the option.
     * @category Data
     */
    value () {
        return this._value;
    }

    /**
     * @description Retrieves a summary of the option.
     * @returns {string} The title of the option.
     * @category Data
     */
    summary () {
        return this.title();
    }

    /**
     * @description Retrieves a note indicating whether the option is picked.
     * @returns {string} A checkmark if the option is picked, otherwise an empty string.
     * @category State
     */
    note () {
        return this.isPicked() ? "✓" : "";
    }

    itemDict () {
        const dict = {
            label: this.title(),
            subtitle: this.subtitle(),
            value: this.value()
        };

        if (this.node()) {
            dict.node = this.node();
        }
        if (this.isLabelOnly()) {
            dict.isLabelOnly = true;
        }
        if (this.spansGridRow()) {
            dict.spansGridRow = true;
        }

        return dict;
    }

    async asyncNodeThumbnailUrl () {
        if (this.node()) {
            return await this.node().asyncNodeThumbnailUrl();
        }
        return null;
    }

    /**
     * @description Whether this option's tile should reserve a leading
     * thumbnail frame. Delegates to the underlying node so a picked option's
     * "✓" (trailing) and its image (leading) coexist and option lists stay
     * aligned.
     * @returns {boolean}
     * @category Display
     */
    nodeExpectsThumbnail () {
        const n = this.node();
        return (n && n.nodeExpectsThumbnail) ? n.nodeExpectsThumbnail() : false;
    }


}.initThisClass());
