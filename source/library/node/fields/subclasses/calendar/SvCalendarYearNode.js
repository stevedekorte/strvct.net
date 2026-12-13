"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvCalendarYearNode
 * @extends SvStorableNode
 * @classdesc A year in SvCalendarDateField's picker: its months (twelve in
 * the Gregorian calendar), three to a row, built when the year is first opened. Temporary, never
 * stored. Its subtitle names the picked day when the date is in this year
 * ("Dec 3"), so the window shows where the pick is.
 */
(class SvCalendarYearNode extends SvStorableNode {

    /**
     * @description A year of a date field.
     * @param {SvCalendarDateField} field
     * @param {Number} year
     * @returns {SvCalendarYearNode}
     * @category Making
     */
    static newFor (field, year) {
        return this.clone().setDateField(field).setYear(year);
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
         * @member {SvCalendarDateField} dateField - the field picking the
         * date.
         * @category Calendar
         */
        {
            const slot = this.newSlot("dateField", null);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("SvCalendarDateField");
            slot.setAllowsNullValue(true);
        }
    }

    initPrototype () {
        this.setShouldStore(false);
        this.setShouldStoreSubnodes(false);
        this.setNodeTileClassName("SvTitledTile");
        this.setNodeCanNavInto(true);
        this.setNodeCanAddSubnode(false);
        this.setNodeCanReorderSubnodes(false);
        this.setCanDelete(false);
    }

    nodeChildrenLayout () {
        return "grid";
    }

    nodeChildrenGridColumnCount () {
        return 3;
    }

    title () {
        return String(this.year());
    }

    /**
     * @description The field's calendar.
     * @returns {SvCalendar}
     * @category Calendar
     */
    calendar () {
        return this.dateField().activeCalendar();
    }

    /**
     * @description The picked day, when the date is in this year ("Dec 3").
     * @returns {String|null}
     * @category Summary
     */
    subtitle () {
        const parts = this.dateField() ? this.dateField().dateParts() : null;
        if (!parts || parts.year !== this.year()) {
            return null;
        }
        return this.calendar().monthName(parts.month, "short") + " " + parts.day;
    }

    /**
     * @description Builds the months when the year is first opened.
     * @category Months
     */
    prepareForFirstAccess () {
        super.prepareForFirstAccess();
        if (this.subnodes().length === 0) {
            const months = Array.from({ length: this.calendar().monthsInYear(this.year()) }, (_, i) => SvCalendarMonthNode.newFor(this.dateField(), this.year(), i + 1));
            this.addSubnodes(months);
        }
    }

    /**
     * @description Moves the picks of the built months to the field's value,
     * and refreshes this year's own subtitle. Posts this node's update
     * without passing it up, which would come back as another sync.
     * @returns {SvCalendarYearNode}
     * @category Syncing
     */
    syncFromField () {
        this.subnodes().forEach(month => month.syncFromField());
        const note = this.didUpdateNodeNote();
        if (note) {
            note.post();
        }
        return this;
    }

}.initThisClass());
