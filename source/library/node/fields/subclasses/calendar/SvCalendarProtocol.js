"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 * @class SvCalendarProtocol
 * @extends Protocol
 * @interface
 * @classdesc What a calendar answers, so a date picker can draw its years,
 * months and days without knowing which calendar it is (Plans/Calendar
 * Views, step 6). SvGregorianCalendar is the one built; an app with another
 * calendar (an invented world's: 30-day months, ten-day weeks) subclasses
 * SvCalendar, implements these, and gets correct grids with no view change.
 *
 * Dates are parts: { year, month, day }, months and days numbered from 1.
 * Weekdays are codes the calendar chooses (the Gregorian calendar uses
 * iCalendar's "MO" … "SU"), in the calendar's fixed order. Names are
 * English (or the app's own words), translated at the model→view boundary
 * like any label.
 *
 * Days outside every month (festival days between months) are not
 * modeled: a calendar can give them a short month of their own.
 */

(class SvCalendarProtocol extends Protocol {

    /**
     * @description The weekday codes in the calendar's order; their count is
     * the week's length, and so a month grid's column count.
     * @returns {Array<String>}
     * @category Weeks
     */
    weekdayCodes () {
    }

    /**
     * @description A weekday's name: "long" ("Monday") or "short", for a
     * month grid's header row ("Mo").
     * @param {String} code
     * @param {String} style - "long" or "short"
     * @returns {String}
     * @category Weeks
     */
    weekdayName (code, style) {
    }

    /**
     * @description The weekday code of a day.
     * @param {Number} year
     * @param {Number} month
     * @param {Number} day
     * @returns {String}
     * @category Weeks
     */
    weekdayCodeOf (year, month, day) {
    }

    /**
     * @description The weekday a week starts on for a locale (a calendar
     * that has one start ignores the locale).
     * @param {String} [localeTag] - defaults to the runtime's locale
     * @returns {String} a weekday code
     * @category Weeks
     */
    defaultFirstWeekday (localeTag) {
    }

    /**
     * @description How many months a year has.
     * @param {Number} year
     * @returns {Number}
     * @category Months
     */
    monthsInYear (year) {
    }

    /**
     * @description How many days a month has.
     * @param {Number} year
     * @param {Number} month
     * @returns {Number}
     * @category Months
     */
    daysInMonth (year, month) {
    }

    /**
     * @description A month's name: "long" ("December") or "short" ("Dec"),
     * short enough for a third of a column.
     * @param {Number} month
     * @param {String} style - "long" or "short"
     * @returns {String}
     * @category Months
     */
    monthName (month, style) {
    }

    /**
     * @description The date at a moment, or null for a calendar with no
     * mapping from real time (a picker then offers no "Today").
     * @param {Date} now
     * @returns {Object|null} { year, month, day }
     * @category Dates
     */
    todayParts (now) {
    }

    /**
     * @description A date as a person reads it ("Thursday, December 3,
     * 2026").
     * @param {Object} parts - { year, month, day }, a real date
     * @returns {String}
     * @category Dates
     */
    summaryForParts (parts) {
    }

}).initThisProtocol();
