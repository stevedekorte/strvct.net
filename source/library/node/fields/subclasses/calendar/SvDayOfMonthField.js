"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvDayOfMonthField
 * @extends SvOptionsNode
 * @classdesc Picks a day of the month, as for an event that recurs monthly
 * (Plans/Calendar Views). Not a date: it belongs to no month, so there are
 * no weekdays to align to.
 *
 * The value is a Number in iCalendar's BYMONTHDAY form (RFC 5545): 1 to 31
 * for that day, -1 for the last day of the month. The picker is the shared
 * options grid: 31 day cells and a "Last day" cell that fills the rest of
 * its row, seven to a row. The summary is the ordinal ("15th", "Last day"),
 * translated at the model→view boundary like any label.
 *
 * What a schedule does on the 29th to 31st of a shorter month is the app's
 * rule, not this field's: the app may state it in shortMonthNote, which the
 * summary shows when one of those days is picked.
 *
 * A slot opts in by naming the field (its type stays "Number"):
 *
 *     const slot = this.newSlot("dayOfMonth", 1);
 *     slot.setSlotType("Number");
 *     slot.setFieldInspectorClassName("SvDayOfMonthField");
 */
(class SvDayOfMonthField extends SvOptionsNode {

    static jsonSchemaDescription () {
        return "A day of the month for a monthly event: 1 to 31, or -1 for the last day.";
    }

    /**
     * @description The value meaning the last day of the month.
     * @returns {Number}
     * @category Values
     */
    static lastDayValue () {
        return -1;
    }

    /**
     * @description Whether a value is a day of the month: an integer from 1
     * to 31, or -1 for the last day.
     * @param {*} v
     * @returns {Boolean}
     * @category Values
     */
    static isDayOfMonthValue (v) {
        return Number.isInteger(v) && ((v >= 1 && v <= 31) || v === this.lastDayValue());
    }

    /**
     * @description The picker's items: the days 1 to 31, then the last day,
     * which fills the rest of its row.
     * @returns {Array<Object>}
     * @category Values
     */
    static dayOfMonthItems () {
        const days = Array.from({ length: 31 }, (_, i) => ({ label: String(i + 1), subtitle: null, value: i + 1 }));
        days.push({ label: "Last day", subtitle: null, value: this.lastDayValue(), spansGridRow: true });
        return days;
    }

    /**
     * @description The ordinal for a value: "1st", "22nd", "Last day";
     * null for a value that is not a day of the month. English, like every
     * label; translation happens at the model→view boundary.
     * @param {*} v
     * @returns {String|null}
     * @category Values
     */
    static summaryForValue (v) {
        if (!this.isDayOfMonthValue(v)) {
            return null;
        }
        if (v === this.lastDayValue()) {
            return "Last day";
        }
        const suffixes = { one: "st", two: "nd", few: "rd", other: "th" };
        return v + suffixes[this.ordinalRules().select(v)];
    }

    /**
     * @description The day a value falls on in a given month, for a
     * schedule: -1 is the month's last day; a day past the end of a short
     * month is the last day under rule "clamp" and null (skip the month)
     * under rule "skip". Which rule applies is the schedule's, not this
     * field's. Null for a value that is not a day of the month.
     * @param {Number} value - 1 to 31, or -1
     * @param {Number} year
     * @param {Number} month - 1 to 12
     * @param {String} [rule="clamp"] - "clamp" or "skip"
     * @returns {Number|null}
     * @category Schedules
     */
    static dayInMonth (value, year, month, rule = "clamp") {
        if (!this.isDayOfMonthValue(value)) {
            return null;
        }
        const last = SvGregorianCalendar.shared().daysInMonth(year, month);
        if (value === this.lastDayValue() || (value > last && rule === "clamp")) {
            return last;
        }
        return value <= last ? value : null;
    }

    /**
     * @description English ordinal rules, made once.
     * @returns {Intl.PluralRules}
     * @category Values
     */
    static ordinalRules () {
        if (!this._ordinalRules) {
            this._ordinalRules = new Intl.PluralRules("en-US", { type: "ordinal" });
        }
        return this._ordinalRules;
    }

    initPrototypeSlots () {
        /**
         * @member {String|null} shortMonthNote - what the app's schedule
         * does in a month without the picked day ("In shorter months, the
         * last day"), shown in the summary when 29, 30 or 31 is picked.
         * Configuration, not stored.
         * @category Configuration
         */
        {
            const slot = this.newSlot("shortMonthNote", null);
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
        }
    }

    initPrototype () {
        this.setKey("Day of month");
        this.setValidItems(SvDayOfMonthField.dayOfMonthItems());
        this.setAllowsMultiplePicks(false);
        this.setChildrenLayout("grid");
        this.setChildrenGridColumnCount(7);
        this.setNodeSubtitleIsChildrenSummary(true);
        this.setNodeCanAddSubnode(false);
        this.setNodeCanReorderSubnodes(false);
    }

    /**
     * @description The picked day as an ordinal, with the app's short-month
     * note on a second line when the day is the 29th to 31st.
     * @returns {String}
     * @category Summary
     */
    subtitle () {
        const v = this.value();
        const summary = SvDayOfMonthField.summaryForValue(v);
        if (summary === null) {
            return "No selection";
        }
        const note = this.shortMonthNote();
        return (note && v >= 29) ? summary + "\n" + note : summary;
    }

    /**
     * @description The summary shown for the field in its parent: the same
     * as the subtitle.
     * @returns {Array<String>|String}
     * @category Summary
     */
    childrenSummary () {
        return [this.subtitle()];
    }

}.initThisClass());
