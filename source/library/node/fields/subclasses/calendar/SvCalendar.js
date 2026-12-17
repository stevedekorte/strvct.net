"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvCalendar
 * @extends ProtoClass
 * @classdesc The base of calendars: what follows from SvCalendarProtocol's
 * answers, the same for every calendar. A subclass answers the protocol
 * (and declares it with addProtocol, which checks it does); this class
 * supplies the week's arithmetic and reads and writes dates.
 *
 * A date's value is a String, "YYYY-MM-DD", in every calendar: ISO 8601 /
 * iCalendar DATE form in the Gregorian one, and the same digits for any
 * other, so a stored date reads the same whichever calendar draws it.
 * Abstract: use a subclass (SvGregorianCalendar.shared()).
 */
(class SvCalendar extends ProtoClass {

    // --- weeks ---

    /**
     * @description How many days a week has.
     * @returns {Number}
     * @category Weeks
     */
    weekLength () {
        return this.weekdayCodes().length;
    }

    /**
     * @description How many days after a week's start a weekday falls
     * (0 to weekLength - 1).
     * @param {String} code - a weekday code
     * @param {String} weekStart - the weekday code the week starts on
     * @returns {Number}
     * @category Weeks
     */
    weekdayOffset (code, weekStart) {
        const codes = this.weekdayCodes();
        return (codes.indexOf(code) - codes.indexOf(weekStart) + codes.length) % codes.length;
    }

    /**
     * @description The weekday codes in order from a week's start.
     * @param {String} weekStart - a weekday code
     * @returns {Array<String>}
     * @category Weeks
     */
    weekdayCodesStartingOn (weekStart) {
        const codes = this.weekdayCodes();
        const start = Math.max(0, codes.indexOf(weekStart));
        return codes.slice(start).concat(codes.slice(0, start));
    }

    // --- dates ---

    /**
     * @description Whether a day exists in this calendar.
     * @param {Object} parts - { year, month, day }
     * @returns {Boolean}
     * @category Dates
     */
    isRealDate (parts) {
        const { year, month, day } = parts;
        return month >= 1 && month <= this.monthsInYear(year) && day >= 1 && day <= this.daysInMonth(year, month);
    }

    /**
     * @description The parts of a value ({ year, month, day }), or null if it
     * is not a date that exists in this calendar ("2026-02-30" is not in the
     * Gregorian one).
     * @param {*} v
     * @returns {Object|null}
     * @category Values
     */
    partsOfValue (v) {
        const match = Type.isString(v) ? v.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
        if (!match) {
            return null;
        }
        const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
        return this.isRealDate(parts) ? parts : null;
    }

    /**
     * @description Whether a value is a date in this calendar
     * ("2026-12-03").
     * @param {*} v
     * @returns {Boolean}
     * @category Values
     */
    isDateValue (v) {
        return this.partsOfValue(v) !== null;
    }

    /**
     * @description The value for a year, month and day.
     * @param {Number} year
     * @param {Number} month
     * @param {Number} day
     * @returns {String}
     * @category Values
     */
    valueForParts (year, month, day) {
        const pad = (n, width) => String(n).padStart(width, "0");
        return pad(year, 4) + "-" + pad(month, 2) + "-" + pad(day, 2);
    }

    /**
     * @description Today's date where the code runs, or null for a calendar
     * with no today.
     * @param {Date} [now]
     * @returns {String|null}
     * @category Values
     */
    todayValue (now = new Date()) {
        const parts = this.todayParts(now);
        return parts ? this.valueForParts(parts.year, parts.month, parts.day) : null;
    }

    /**
     * @description The summary for a value, or null for a value that is not
     * a date in this calendar.
     * @param {*} v
     * @returns {String|null}
     * @category Values
     */
    summaryForValue (v) {
        const parts = this.partsOfValue(v);
        return parts ? this.summaryForParts(parts) : null;
    }

}.initThisClass());
