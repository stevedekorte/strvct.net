"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvWeekdayOfMonthField
 * @extends SvField
 * @classdesc Picks a weekday of the month, as for an event that recurs
 * monthly on "the first Saturday" or "the last Friday" (Plans/Calendar
 * Views). Like SvDayOfMonthField, it belongs to no particular month.
 *
 * The value is a String in iCalendar's BYDAY form with an ordinal
 * (RFC 5545): "1SA" for the first Saturday, "-1FR" for the last Friday.
 * The ordinal is 1 to 4 or -1 (last); the weekday is MO, TU, WE, TH, FR,
 * SA or SU. The value is the only state: the field reads and writes its
 * two parts through the slot.
 *
 * The picker is two plain options lists: which (1st … 4th, Last) and the
 * weekday (starting on firstWeekday). Short lists
 * read better as lists than as grids, whose cells clipped the names. Both target this field, which answers
 * ordinal()/setOrdinal() and weekday()/setWeekday() from the slot's value.
 * Picking one part while the value is unset takes the other part's first
 * item. The summary reads "1st Saturday", translated at the model→view
 * boundary like any label.
 *
 * A slot opts in by naming the field (its type stays "String"):
 *
 *     const slot = this.newSlot("weekdayOfMonth", "1SA");
 *     slot.setSlotType("String");
 *     slot.setFieldInspectorClassName("SvWeekdayOfMonthField");
 */
(class SvWeekdayOfMonthField extends SvField {

    static jsonSchemaDescription () {
        return "A weekday of the month for a monthly event, in iCalendar BYDAY form: \"1SA\" for the first Saturday, \"-1FR\" for the last Friday.";
    }

    /**
     * @description The ordinals: 1 to 4, and -1 for the last, labeled
     * "1st" to "4th" and "Last".
     * @returns {Array<Object>}
     * @category Values
     */
    static ordinalItems () {
        const labels = ["1st", "2nd", "3rd", "4th", "Last"];
        const values = [1, 2, 3, 4, -1];
        return values.map((value, i) => ({ label: labels[i], subtitle: null, value: value }));
    }

    /**
     * @description The weekdays in iCalendar order (Monday first), labeled
     * with their full names.
     * @returns {Array<Object>}
     * @category Values
     */
    static weekdayItems () {
        const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
        return names.map(name => ({ label: name, subtitle: null, value: name.slice(0, 2).toUpperCase() }));
    }

    /**
     * @description The weekdays starting on a given one ("SU" puts Sunday
     * first).
     * @param {String} firstWeekday - a weekday code
     * @returns {Array<Object>}
     * @category Values
     */
    static weekdayItemsStartingOn (firstWeekday) {
        const items = this.weekdayItems();
        const start = Math.max(0, items.findIndex(item => item.value === firstWeekday));
        return items.slice(start).concat(items.slice(0, start));
    }

    /**
     * @description The parts of a value ({ ordinal, weekday }), or null if
     * it is not a weekday of the month.
     * @param {*} v
     * @returns {Object|null}
     * @category Values
     */
    static partsOfValue (v) {
        const match = Type.isString(v) ? v.match(/^(-1|[1-4])(MO|TU|WE|TH|FR|SA|SU)$/) : null;
        return match ? { ordinal: Number(match[1]), weekday: match[2] } : null;
    }

    /**
     * @description Whether a value is a weekday of the month ("1SA",
     * "-1FR").
     * @param {*} v
     * @returns {Boolean}
     * @category Values
     */
    static isWeekdayOfMonthValue (v) {
        return this.partsOfValue(v) !== null;
    }

    /**
     * @description The value for an ordinal and a weekday code.
     * @param {Number} ordinal
     * @param {String} weekday
     * @returns {String}
     * @category Values
     */
    static valueForParts (ordinal, weekday) {
        return String(ordinal) + weekday;
    }

    /**
     * @description The summary for a value ("1st Saturday", "Last
     * Friday"), or null for a value that is not a weekday of the month.
     * English, like every label.
     * @param {*} v
     * @returns {String|null}
     * @category Values
     */
    static summaryForValue (v) {
        const parts = this.partsOfValue(v);
        if (!parts) {
            return null;
        }
        const label = (items, value) => items.find(item => item.value === value).label;
        return label(this.ordinalItems(), parts.ordinal) + " " + label(this.weekdayItems(), parts.weekday);
    }

    /**
     * @description The day a value falls on in a given month, for a
     * schedule: "2MO" is the second Monday, "-1FR" the last Friday. Every
     * month has at least four of each weekday and a last one, so this is
     * never null for a valid value (unlike the 29th to 31st of
     * SvDayOfMonthField). Null for a value that is not a weekday of the
     * month.
     * @param {String} value
     * @param {Number} year
     * @param {Number} month - 1 to 12
     * @returns {Number|null}
     * @category Schedules
     */
    static dayInMonth (value, year, month) {
        const parts = this.partsOfValue(value);
        if (!parts) {
            return null;
        }
        const calendar = SvGregorianCalendar.shared();
        if (parts.ordinal > 0) {
            const first = 1 + calendar.weekdayOffset(parts.weekday, calendar.weekdayCodeOf(year, month, 1));
            return first + 7 * (parts.ordinal - 1);
        }
        const last = calendar.daysInMonth(year, month);
        return last - calendar.weekdayOffset(calendar.weekdayCodeOf(year, month, last), parts.weekday);
    }

    initPrototypeSlots () {
        /**
         * @member {String} firstWeekday - the weekday the weekday list
         * starts on: "MO" (iCalendar's default week start) unless the app
         * sets its locale's ("SU"). Configuration, not stored.
         * @category Configuration
         */
        {
            const slot = this.newSlot("firstWeekday", "MO");
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("copyValue");
            slot.setSlotType("String");
        }

        /**
         * @member {SvOptionsNode} ordinalOptions - the "which" list. Not
         * stored: made with the field.
         * @category Picker
         */
        {
            const slot = this.newSlot("ordinalOptions", null);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("SvOptionsNode");
            slot.setAllowsNullValue(true);
        }

        /**
         * @member {SvOptionsNode} weekdayOptions - the weekday list. Not
         * stored: made with the field.
         * @category Picker
         */
        {
            const slot = this.newSlot("weekdayOptions", null);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("SvOptionsNode");
            slot.setAllowsNullValue(true);
        }
    }

    initPrototype () {
        this.setShouldStore(false);
        this.setShouldStoreSubnodes(false);
        this.setKey("Weekday of month");
        this.setKeyIsEditable(false);
        this.setValueIsEditable(false);
        this.setNodeTileClassName("SvTitledTile");
        this.setNodeCanNavInto(true);
        this.setNoteIconName("right-arrow");
        this.setNodeCanAddSubnode(false);
        this.setNodeCanReorderSubnodes(false);
    }

    finalInit () {
        super.finalInit();
        this.setupPickers();
        return this;
    }

    /**
     * @description Makes the two lists, each targeting this field.
     * @returns {SvWeekdayOfMonthField}
     * @category Picker
     */
    setupPickers () {
        this.setOrdinalOptions(this.newPicker("Which", "ordinal", SvWeekdayOfMonthField.ordinalItems()));
        this.setWeekdayOptions(this.newPicker("Weekday", "weekday", this.weekdayItems()));
        this.removeAllSubnodes();
        this.addSubnodes([this.ordinalOptions(), this.weekdayOptions()]);
        return this;
    }

    /**
     * @description One options list of its items, picking one.
     * @param {String} key - its label
     * @param {String} valueMethod - the part of this field it picks
     * @param {Array<Object>} items
     * @returns {SvOptionsNode}
     * @category Picker
     */
    newPicker (key, valueMethod, items) {
        const picker = SvOptionsNode.clone();
        picker.setShouldStore(false);
        picker.setShouldStoreSubnodes(false);
        picker.setKey(key);
        picker.setValidItems(items);
        picker.setAllowsMultiplePicks(false);
        picker.setNodeSubtitleIsChildrenSummary(true);
        picker.setNodeCanAddSubnode(false);
        picker.setNodeCanReorderSubnodes(false);
        picker.setCanDelete(false);
        picker.setValueMethod(valueMethod);
        picker.setTarget(this);
        return picker;
    }

    /**
     * @description The weekday items, starting on firstWeekday.
     * @returns {Array<Object>}
     * @category Picker
     */
    weekdayItems () {
        return SvWeekdayOfMonthField.weekdayItemsStartingOn(this.firstWeekday());
    }

    /**
     * @description Reorders the weekday list when the week start changes.
     * @category Picker
     */
    didUpdateSlotFirstWeekday () {
        const picker = this.weekdayOptions();
        if (picker) {
            picker.setValidItems(this.weekdayItems());
            picker.removeAllSubnodes();
            picker.setupSubnodes();
        }
    }

    // --- the parts, read and written through the slot ---

    /**
     * @description The value's parts, or null while it is unset or invalid.
     * @returns {Object|null}
     * @category Parts
     */
    parts () {
        return SvWeekdayOfMonthField.partsOfValue(this.value());
    }

    /**
     * @description The ordinal: 1 to 4, -1 for the last; null if unset.
     * @returns {Number|null}
     * @category Parts
     */
    ordinal () {
        const parts = this.parts();
        return parts ? parts.ordinal : null;
    }

    /**
     * @description Sets the ordinal, keeping the weekday (or taking the
     * first weekday if there is none yet).
     * @param {Number} n
     * @returns {SvWeekdayOfMonthField}
     * @category Parts
     */
    setOrdinal (n) {
        const weekday = this.weekday() || this.weekdayItems()[0].value;
        return this.setPartsIfValid(n, weekday);
    }

    /**
     * @description The weekday code ("SA"); null if unset.
     * @returns {String|null}
     * @category Parts
     */
    weekday () {
        const parts = this.parts();
        return parts ? parts.weekday : null;
    }

    /**
     * @description Sets the weekday, keeping the ordinal (or taking the
     * first if there is none yet).
     * @param {String} code
     * @returns {SvWeekdayOfMonthField}
     * @category Parts
     */
    setWeekday (code) {
        const ordinal = this.ordinal() || SvWeekdayOfMonthField.ordinalItems()[0].value;
        return this.setPartsIfValid(ordinal, code);
    }

    /**
     * @description Writes the value for two parts to the slot, if they make
     * a weekday of the month (a cleared pick, null, changes nothing).
     * @param {Number} ordinal
     * @param {String} weekday
     * @returns {SvWeekdayOfMonthField}
     * @category Parts
     */
    setPartsIfValid (ordinal, weekday) {
        const v = SvWeekdayOfMonthField.valueForParts(ordinal, weekday);
        if (SvWeekdayOfMonthField.isWeekdayOfMonthValue(v)) {
            this.setValue(v);
        }
        return this;
    }

    // --- syncing and the summary ---

    /**
     * @description Moves both lists' picks to the slot's value. Posts no
     * update of its own: this field is a subnode of its target, so an update
     * here would bubble to the target and come back as another sync.
     * @returns {SvWeekdayOfMonthField}
     * @category Syncing
     */
    syncFromTarget () {
        super.syncFromTarget();
        [this.ordinalOptions(), this.weekdayOptions()].forEach(picker => picker.syncFromTarget());
        return this;
    }

    /**
     * @description Builds the lists' options when the field is first shown.
     * @category Syncing
     */
    prepareForFirstAccess () {
        super.prepareForFirstAccess();
        [this.ordinalOptions(), this.weekdayOptions()].forEach(picker => picker.prepareForFirstAccess());
    }

    /**
     * @description What is wrong with a value: it must be a weekday of the
     * month or null, and meet the slot's constraints.
     * @param {*} v
     * @returns {String|null}
     * @category Validation
     */
    validateValue (v) {
        if (v !== null && !SvWeekdayOfMonthField.isWeekdayOfMonthValue(v)) {
            return "not a weekday of the month: " + JSON.stringify(v);
        }
        return super.validateValue(v);
    }

    /**
     * @description The field's title: its key.
     * @returns {String}
     * @category Summary
     */
    title () {
        return this.key();
    }

    /**
     * @description The picked weekday of the month ("1st Saturday").
     * @returns {String}
     * @category Summary
     */
    subtitle () {
        return SvWeekdayOfMonthField.summaryForValue(this.value()) || "No selection";
    }

    /**
     * @description A picker reads as its choice in a document, never as its
     * lists.
     * @returns {Boolean}
     * @category Layout
     */
    nodeIsInlined () {
        return false;
    }

}.initThisClass());
