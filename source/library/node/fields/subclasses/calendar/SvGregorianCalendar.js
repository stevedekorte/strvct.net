"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvGregorianCalendar
 * @extends SvCalendar
 * @classdesc The Gregorian calendar, through JavaScript's Date and Intl:
 * the calendar every picker uses unless it is given another. Weekdays are
 * iCalendar's codes, "MO" … "SU", Monday first. Names are English, like
 * every label, and translated at the model→view boundary.
 */
(class SvGregorianCalendar extends SvCalendar {

    static initClass () {
        this.setIsSingleton(true);
    }

    initPrototype () {
        this.addProtocol(SvCalendarProtocol);
    }

    // --- weeks ---

    weekdayCodes () {
        return ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
    }

    /**
     * @description "Monday", or "Mo" for "short".
     * @param {String} code
     * @param {String} style - "long" or "short"
     * @returns {String}
     * @category Weeks
     */
    weekdayName (code, style) {
        const index = this.weekdayCodes().indexOf(code);
        const format = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
        const name = format.format(new Date(Date.UTC(2024, 0, 1 + index))); // 2024-01-01 is a Monday
        return style === "short" ? name.slice(0, 2) : name;
    }

    weekdayCodeOf (year, month, day) {
        const sundayFirst = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
        return this.weekdayCodes()[(sundayFirst + 6) % 7];
    }

    /**
     * @description The locale's week info where the platform has it, else
     * by region (Sunday in the regions that start there, Monday elsewhere,
     * as ISO 8601 does).
     * @param {String} [localeTag] - defaults to the runtime's locale
     * @returns {String} a weekday code
     * @category Weeks
     */
    defaultFirstWeekday (localeTag) {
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
     * @category Weeks
     */
    sundayFirstRegions () {
        return ["US", "CA", "MX", "BR", "JP", "KR", "TW", "HK", "IL", "PH", "IN", "ZA", "SA", "PE", "CO", "VE", "GT", "PA", "DO", "PR"];
    }

    // --- months ---

    monthsInYear (/*year*/) {
        return 12;
    }

    daysInMonth (year, month) {
        return new Date(Date.UTC(year, month, 0)).getUTCDate();
    }

    monthName (month, style = "long") {
        const format = new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" });
        return format.format(new Date(Date.UTC(2000, month - 1, 1)));
    }

    // --- dates ---

    /**
     * @description The local date at a moment.
     * @param {Date} [now]
     * @returns {Object} { year, month, day }
     * @category Dates
     */
    todayParts (now = new Date()) {
        return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
    }

    /**
     * @description "Thursday, December 3, 2026".
     * @param {Object} parts - { year, month, day }
     * @returns {String}
     * @category Dates
     */
    summaryForParts (parts) {
        const options = { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" };
        return new Intl.DateTimeFormat("en-US", options).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
    }

}.initThisClass());
