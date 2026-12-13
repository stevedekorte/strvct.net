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

    // --- calendar arithmetic (Gregorian; Plans/Calendar Views step 6 puts it behind a protocol) ---

    /**
     * @description The weekday codes in iCalendar order, Monday first.
     * @returns {Array<String>}
     * @category Calendar
     */
    static weekdayCodes () {
        return ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    }

    /**
     * @description How many days a month has.
     * @param {Number} year
     * @param {Number} month - 1 to 12
     * @returns {Number}
     * @category Calendar
     */
    static daysInMonth (year, month) {
        return new Date(Date.UTC(year, month, 0)).getUTCDate();
    }

    /**
     * @description The weekday code of a day ("MO" … "SU").
     * @param {Number} year
     * @param {Number} month - 1 to 12
     * @param {Number} day
     * @returns {String}
     * @category Calendar
     */
    static weekdayCodeOf (year, month, day) {
        const sundayFirst = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
        return this.weekdayCodes()[(sundayFirst + 6) % 7];
    }

    /**
     * @description How many days after a week's start a weekday falls
     * (0 to 6).
     * @param {String} code - a weekday code
     * @param {String} weekStart - the weekday code the week starts on
     * @returns {Number}
     * @category Calendar
     */
    static weekdayOffset (code, weekStart) {
        const codes = this.weekdayCodes();
        return (codes.indexOf(code) - codes.indexOf(weekStart) + 7) % 7;
    }

    /**
     * @description A month's English name, long ("December") or short
     * ("Dec"). Translated at the model→view boundary like any label.
     * @param {Number} month - 1 to 12
     * @param {String} [style="long"]
     * @returns {String}
     * @category Calendar
     */
    static monthName (month, style = "long") {
        const format = new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" });
        return format.format(new Date(Date.UTC(2000, month - 1, 1)));
    }

    /**
     * @description The first day of the week for a locale: its week info
     * where the platform has it, else by region (Sunday in the regions that
     * start there, Monday elsewhere, as ISO 8601 does).
     * @param {String} [localeTag] - defaults to the runtime's locale
     * @returns {String} a weekday code
     * @category Calendar
     */
    static defaultFirstWeekday (localeTag) {
        const tag = localeTag || new Intl.DateTimeFormat().resolvedOptions().locale;
        const locale = new Intl.Locale(tag);
        const info = Type.isFunction(locale.getWeekInfo) ? locale.getWeekInfo() : locale.weekInfo;
        if (info && Number.isInteger(info.firstDay)) {
            return this.weekdayCodes()[info.firstDay - 1]; // 1 is Monday, 7 is Sunday
        }
        const region = locale.maximize().region;
        return this.sundayFirstRegions().includes(region) ? "SU" : "MO";
    }

    /**
     * @description Regions whose weeks start on Sunday, for platforms
     * without week info.
     * @returns {Array<String>}
     * @category Calendar
     */
    static sundayFirstRegions () {
        return ["US", "CA", "MX", "BR", "JP", "KR", "TW", "HK", "IL", "PH", "IN", "ZA", "SA", "PE", "CO", "VE", "GT", "PA", "DO", "PR"];
    }

    // --- values ---

    /**
     * @description The parts of a value ({ year, month, day }), or null if it
     * is not a calendar date that exists ("2026-02-30" is not).
     * @param {*} v
     * @returns {Object|null}
     * @category Values
     */
    static partsOfValue (v) {
        const match = Type.isString(v) ? v.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
        if (!match) {
            return null;
        }
        const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
        const isReal = parts.month >= 1 && parts.month <= 12 && parts.day >= 1 && parts.day <= this.daysInMonth(parts.year, parts.month);
        return isReal ? parts : null;
    }

    /**
     * @description Whether a value is a calendar date ("2026-12-03").
     * @param {*} v
     * @returns {Boolean}
     * @category Values
     */
    static isCalendarDateValue (v) {
        return this.partsOfValue(v) !== null;
    }

    /**
     * @description The value for a year, month and day.
     * @param {Number} year
     * @param {Number} month - 1 to 12
     * @param {Number} day
     * @returns {String}
     * @category Values
     */
    static valueForParts (year, month, day) {
        const pad = (n, width) => String(n).padStart(width, "0");
        return pad(year, 4) + "-" + pad(month, 2) + "-" + pad(day, 2);
    }

    /**
     * @description Today's date where the code runs.
     * @param {Date} [now]
     * @returns {String}
     * @category Values
     */
    static todayValue (now = new Date()) {
        return this.valueForParts(now.getFullYear(), now.getMonth() + 1, now.getDate());
    }

    /**
     * @description The summary for a value ("Thursday, December 3, 2026"),
     * or null for a value that is not a calendar date. English, like every
     * label.
     * @param {*} v
     * @returns {String|null}
     * @category Values
     */
    static summaryForValue (v) {
        const parts = this.partsOfValue(v);
        if (!parts) {
            return null;
        }
        const options = { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" };
        return new Intl.DateTimeFormat("en-US", options).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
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
        return this.firstWeekday() || SvCalendarDateField.defaultFirstWeekday();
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
        return SvCalendarDateField.isCalendarDateValue(v) ? v : null;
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
        const isAccepted = (v === null) ? this.allowsNoDate() : SvCalendarDateField.isCalendarDateValue(v);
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
        return SvCalendarDateField.partsOfValue(this.date());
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
            const parts = this.dateParts() || SvCalendarDateField.partsOfValue(SvCalendarDateField.todayValue());
            this.setWindowStart(SvCalendarDateField.windowStartFor(parts.year));
        }
        if (this.subnodes().length === 0) {
            this.setupWindow();
        }
    }

    /**
     * @description The window's cells: earlier years, its twelve years,
     * later years, today.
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
        this.addSubnode(SvCalendarWindowAction.newFor(this, "Today", "pickToday"));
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
        const today = SvCalendarDateField.todayValue();
        const start = SvCalendarDateField.windowStartFor(SvCalendarDateField.partsOfValue(today).year);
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
        if (v !== null && !SvCalendarDateField.isCalendarDateValue(v)) {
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
        return SvCalendarDateField.summaryForValue(this.value()) || "No selection";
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
