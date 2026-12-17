"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvCalendarDateField
 * @extends SvField
 * @classdesc Picks a calendar date: a day, not a moment (Plans/Calendar
 * Views, step 5). The value is a String in ISO 8601 / iCalendar DATE form,
 * "YYYY-MM-DD", with no time zone, so the 3rd is the 3rd wherever it is
 * read. (SvDateField stores a timestamp of local midnight, which is right
 * for a moment and can read as the day before in another zone.)
 *
 * The picker is a lazy tree whose levels are columns. This field's own
 * column is a window of twelve years, three to a row, with "Earlier years",
 * "Later years" and "Today"; a year (SvCalendarYearNode) holds its months;
 * a month (SvCalendarMonthNode) is an options grid of its days under a row
 * of weekday names. Only the levels opened are built, and nothing but the
 * value is stored. Where there is room the levels sit side by side, so
 * looking one column left is the zoom; where there is not, they compact as
 * every column does.
 *
 * The calendar is SvGregorianCalendar unless the app gives the field
 * another (setCalendar, anything answering SvCalendarProtocol through
 * SvCalendar): its weeks, months and names make the grids, and its dates
 * are written in the same "YYYY-MM-DD" digits.
 *
 * A slot opts in by naming the field (its type stays "String"):
 *
 *     const slot = this.newSlot("playDate", null);
 *     slot.setSlotType("String");
 *     slot.setAllowsNullValue(true);
 *     slot.setFieldInspectorClassName("SvCalendarDateField");
 */
(class SvCalendarDateField extends SvField {

    static jsonSchemaDescription () {
        return "A calendar date with no time or time zone, as \"YYYY-MM-DD\".";
    }

    /**
     * @description How many years the window shows.
     * @returns {Number}
     * @category Years Window
     */
    static windowSize () {
        return 12;
    }

    /**
     * @description The first year of the window holding a year: a multiple
     * of the window size (2026 is in 2016–2027).
     * @param {Number} year
     * @returns {Number}
     * @category Years Window
     */
    static windowStartFor (year) {
        return Math.floor(year / this.windowSize()) * this.windowSize();
    }

    initPrototypeSlots () {
        /**
         * @member {SvCalendar|null} calendar - the calendar the picker
         * draws; null for the Gregorian one. Configuration, not stored.
         * @category Configuration
         */
        {
            const slot = this.newSlot("calendar", null);
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("SvCalendar");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {String|null} firstWeekday - the weekday a month's rows
         * start on ("MO", "SU"); null for the locale's. Configuration, not
         * stored.
         * @category Configuration
         */
        {
            const slot = this.newSlot("firstWeekday", null);
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {Number|null} windowStart - the first year of the window
         * shown; null until the field is first opened, when it is set
         * around the value (or today). Not stored.
         * @category Years Window
         */
        {
            const slot = this.newSlot("windowStart", null);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
        }
    }

    initPrototype () {
        this.setShouldStore(false);
        this.setShouldStoreSubnodes(false);
        this.setKey("Date");
        this.setKeyIsEditable(false);
        this.setValueIsEditable(false);
        this.setNodeTileClassName("SvTitledTile");
        this.setNodeCanNavInto(true);
        this.setNoteIconName("right-arrow");
        this.setNodeCanAddSubnode(false);
        this.setNodeCanReorderSubnodes(false);
    }

    // --- layout: the years window is a grid, three to a row ---

    nodeChildrenLayout () {
        return "grid";
    }

    nodeChildrenGridColumnCount () {
        return 3;
    }

    /**
     * @description The weekday a month's rows start on: firstWeekday, or
     * the locale's.
     * @returns {String}
     * @category Configuration
     */
    weekStart () {
        return this.firstWeekday() || this.activeCalendar().defaultFirstWeekday();
    }

    /**
     * @description The calendar drawn: the one given, or the Gregorian.
     * @returns {SvCalendar}
     * @category Configuration
     */
    activeCalendar () {
        return this.calendar() || SvGregorianCalendar.shared();
    }

    // --- the value, read and written through the slot ---

    /**
     * @description The picked date, or null while it is unset or invalid.
     * The month grids read the value through this.
     * @returns {String|null}
     * @category Value
     */
    date () {
        const v = this.value();
        return this.activeCalendar().isDateValue(v) ? v : null;
    }

    /**
     * @description Sets the date: a calendar date, or null where the slot
     * accepts null (a second tap on the picked day). Anything else changes
     * nothing. Then moves every built month's pick.
     * @param {String|null} v
     * @returns {SvCalendarDateField}
     * @category Value
     */
    setDate (v) {
        const isAccepted = (v === null) ? this.allowsNoDate() : this.activeCalendar().isDateValue(v);
        if (isAccepted && v !== this.value()) {
            this.setValue(v);
            this.syncLevels();
        }
        return this;
    }

    /**
     * @description Whether the date may be cleared: the slot accepts null
     * (no slot: it may).
     * @returns {Boolean}
     * @category Value
     */
    allowsNoDate () {
        const slot = this.targetSlot();
        return slot ? slot.allowsNullValue() : true;
    }

    /**
     * @description The picked date's parts, or null.
     * @returns {Object|null}
     * @category Value
     */
    dateParts () {
        return this.activeCalendar().partsOfValue(this.date());
    }

    // --- the years window ---

    /**
     * @description Builds the window when the field is first shown, around
     * the value's year (or this year).
     * @category Years Window
     */
    prepareForFirstAccess () {
        super.prepareForFirstAccess();
        if (this.windowStart() === null) {
            this.setWindowStart(SvCalendarDateField.windowStartFor(this.yearToShow()));
        }
        if (this.subnodes().length === 0) {
            this.setupWindow();
        }
    }

    /**
     * @description The year the window first shows: the value's, else
     * today's, else year 1 (a calendar with no today).
     * @returns {Number}
     * @category Years Window
     */
    yearToShow () {
        const parts = this.dateParts() || this.activeCalendar().todayParts(new Date());
        return parts ? parts.year : 1;
    }

    /**
     * @description The window's cells: earlier years, its twelve years,
     * later years, and today where the calendar has one.
     * @returns {SvCalendarDateField}
     * @category Years Window
     */
    setupWindow () {
        const start = this.windowStart();
        const years = Array.from({ length: SvCalendarDateField.windowSize() }, (_, i) => SvCalendarYearNode.newFor(this, start + i));
        this.removeAllSubnodes();
        this.addSubnode(SvCalendarWindowAction.newFor(this, "Earlier years", "showEarlierYears"));
        this.addSubnodes(years);
        this.addSubnode(SvCalendarWindowAction.newFor(this, "Later years", "showLaterYears"));
        if (this.activeCalendar().todayValue() !== null) {
            this.addSubnode(SvCalendarWindowAction.newFor(this, "Today", "pickToday"));
        }
        return this;
    }

    /**
     * @description Moves the window by some years, in place.
     * @param {Number} count
     * @returns {SvCalendarDateField}
     * @category Years Window
     */
    moveWindowBy (count) {
        this.setWindowStart(this.windowStart() + count);
        return this.setupWindow();
    }

    showEarlierYears () {
        return this.moveWindowBy(-SvCalendarDateField.windowSize());
    }

    showLaterYears () {
        return this.moveWindowBy(SvCalendarDateField.windowSize());
    }

    /**
     * @description Picks today's date, and moves the window to its year.
     * @returns {SvCalendarDateField}
     * @category Years Window
     */
    pickToday () {
        const today = this.activeCalendar().todayValue();
        if (today === null) {
            return this;
        }
        const start = SvCalendarDateField.windowStartFor(this.activeCalendar().partsOfValue(today).year);
        if (start !== this.windowStart()) {
            this.setWindowStart(start);
            this.setupWindow();
        }
        return this.setDate(today);
    }

    /**
     * @description The window's year nodes.
     * @returns {Array<SvCalendarYearNode>}
     * @category Years Window
     */
    yearNodes () {
        return this.subnodes().filter(sn => sn.thisClass().isKindOf(SvCalendarYearNode));
    }

    // --- syncing and the summary ---

    /**
     * @description Moves the picks of every built level to the value.
     * @returns {SvCalendarDateField}
     * @category Syncing
     */
    syncLevels () {
        this.yearNodes().forEach(year => year.syncFromField());
        return this;
    }

    /**
     * @description Follows a change of the slot. Posts no update of its
     * own (see SvWeekdayOfMonthField.syncFromTarget).
     * @returns {SvCalendarDateField}
     * @category Syncing
     */
    syncFromTarget () {
        super.syncFromTarget();
        return this.syncLevels();
    }

    /**
     * @description What is wrong with a value: it must be a calendar date
     * or null, and meet the slot's constraints.
     * @param {*} v
     * @returns {String|null}
     * @category Validation
     */
    validateValue (v) {
        if (v !== null && !this.activeCalendar().isDateValue(v)) {
            return "not a calendar date (YYYY-MM-DD): " + JSON.stringify(v);
        }
        return super.validateValue(v);
    }

    title () {
        return this.key();
    }

    /**
     * @description The picked date ("Thursday, December 3, 2026").
     * @returns {String}
     * @category Summary
     */
    subtitle () {
        return this.activeCalendar().summaryForValue(this.value()) || "No selection";
    }

    /**
     * @description A picker reads as its choice in a document, never as its
     * levels.
     * @returns {Boolean}
     * @category Layout
     */
    nodeIsInlined () {
        return false;
    }

}.initThisClass());
