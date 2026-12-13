"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvCalendarMonthNode
 * @extends SvOptionsNode
 * @classdesc A month in SvCalendarDateField's picker: an options grid of
 * its days, seven to a row under a row of weekday names, with blanks before
 * the 1st (the names and blanks are labels, never picked). The week starts
 * on the field's weekStart. Its target is the field, through date() /
 * setDate(), so a tap on a day sets the field's slot. Temporary, never
 * stored; its days are built when it is first opened.
 */
(class SvCalendarMonthNode extends SvOptionsNode {

    /**
     * @description A month of a date field.
     * @param {SvCalendarDateField} field
     * @param {Number} year
     * @param {Number} month - 1 to 12
     * @returns {SvCalendarMonthNode}
     * @category Making
     */
    static newFor (field, year, month) {
        const node = this.clone();
        node.setYear(year);
        node.setMonth(month);
        node.setKey(SvCalendarDateField.monthName(month, "short")); // "September" clips in a third of a column
        node.setValueMethod("date");
        node.setTarget(field);
        node.setValidItems(node.dayItems());
        return node;
    }

    initPrototypeSlots () {
        /**
         * @member {Number} year
         * @category Calendar
         */
        {
            const slot = this.newSlot("year", 2000);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Number");
        }

        /**
         * @member {Number} month - 1 to 12
         * @category Calendar
         */
        {
            const slot = this.newSlot("month", 1);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Number");
        }
    }

    initPrototype () {
        this.setShouldStore(false);
        this.setShouldStoreSubnodes(false);
        this.setAllowsMultiplePicks(false);
        this.setChildrenLayout("grid");
        this.setChildrenGridColumnCount(7);
        this.setNodeTileClassName("SvTitledTile");
        this.setNoteIconName(null);
        this.setNodeCanAddSubnode(false);
        this.setNodeCanReorderSubnodes(false);
        this.setNodeCanEditTitle(false);
        this.setCanDelete(false);
    }

    /**
     * @description The field picking the date.
     * @returns {SvCalendarDateField}
     * @category Calendar
     */
    dateField () {
        return this.target();
    }

    /**
     * @description The week's start, from the field.
     * @returns {String}
     * @category Calendar
     */
    weekStart () {
        return this.dateField() ? this.dateField().weekStart() : "MO";
    }

    /**
     * @description The grid's items: a weekday name per column, a blank per
     * day before the 1st, then the days, each valued as its date.
     * @returns {Array<Object>}
     * @category Days
     */
    dayItems () {
        return this.weekdayHeaderItems().concat(this.blankItems(), this.dateItems());
    }

    /**
     * @description The weekday names, from the week's start ("Mo" … "Su").
     * @returns {Array<Object>}
     * @category Days
     */
    weekdayHeaderItems () {
        const codes = SvCalendarDateField.weekdayCodes();
        const start = codes.indexOf(this.weekStart());
        const ordered = codes.slice(start).concat(codes.slice(0, start));
        return ordered.map(code => ({ label: code.charAt(0) + code.charAt(1).toLowerCase(), subtitle: null, value: "weekday-" + code, isLabelOnly: true }));
    }

    /**
     * @description The blanks before the 1st, so it falls under its weekday.
     * @returns {Array<Object>}
     * @category Days
     */
    blankItems () {
        const firstCode = SvCalendarDateField.weekdayCodeOf(this.year(), this.month(), 1);
        const count = SvCalendarDateField.weekdayOffset(firstCode, this.weekStart());
        return Array.from({ length: count }, (_, i) => ({ label: "\u00a0", subtitle: null, value: "blank-" + i, isLabelOnly: true })); // a space with a line's height, so the row's cells line up
    }

    /**
     * @description The month's days, each valued as its date ("2026-12-03").
     * @returns {Array<Object>}
     * @category Days
     */
    dateItems () {
        const count = SvCalendarDateField.daysInMonth(this.year(), this.month());
        return Array.from({ length: count }, (_, i) => ({ label: String(i + 1), subtitle: null, value: SvCalendarDateField.valueForParts(this.year(), this.month(), i + 1) }));
    }

    /**
     * @description A second tap on the picked day clears the date where the
     * field's slot accepts null.
     * @returns {Boolean}
     * @category Picks
     */
    allowsNoPick () {
        return this.dateField() ? this.dateField().allowsNoDate() : true;
    }

    /**
     * @description Moves the pick to the field's value (rebuilding the days
     * if the week's start changed), and refreshes this month's subtitle.
     * Posts this node's update without passing it up.
     * @returns {SvCalendarMonthNode}
     * @category Syncing
     */
    syncFromField () {
        this.setValidItems(this.dayItems());
        if (this.subnodes().length > 0) {
            this.setupSubnodes();
        }
        const note = this.didUpdateNodeNote();
        if (note) {
            note.post();
        }
        return this;
    }

    title () {
        return this.key();
    }

    /**
     * @description The picked day, when the date is in this month ("3rd").
     * @returns {String|null}
     * @category Summary
     */
    subtitle () {
        const parts = this.dateField() ? this.dateField().dateParts() : null;
        if (!parts || parts.year !== this.year() || parts.month !== this.month()) {
            return null;
        }
        return SvDayOfMonthField.summaryForValue(parts.day);
    }

}.initThisClass());
