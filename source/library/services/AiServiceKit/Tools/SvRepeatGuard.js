"use strict";

/**
 * @module library.services.AiServiceKit.Tools
 */

/**
 * @class SvRepeatGuard
 * @extends ProtoClass
 * @classdesc Counts how many sends in a row carried each key, to stop a
 * loop: the same failure sent back to the AI turn after turn, or the same
 * runtime event the AI's reply keeps causing. A send that does not carry a
 * key breaks that key's streak. Session-local; nothing is stored.
 *
 *   guard.recordSend(keys)   // after a send: extend these streaks, break the rest
 *   guard.isAtLimit(key)     // has this key been sent `limit` times in a row?
 *   guard.forget(keys)       // start these keys over
 */
(class SvRepeatGuard extends ProtoClass {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("limit", 3);
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("counts", null);
            slot.setSlotType("Map");
            slot.setAllowsNullValue(true);
        }
    }

    init () {
        super.init();
        this.setCounts(new Map());
        return this;
    }

    /**
     * @description How many sends in a row carried the key.
     * @param {String} key
     * @returns {Number}
     * @category Counting
     */
    countOf (key) {
        return this.counts().get(key) || 0;
    }

    /**
     * @description Whether the key has been sent `limit` times in a row.
     * @param {String} key
     * @returns {Boolean}
     * @category Counting
     */
    isAtLimit (key) {
        return this.countOf(key) >= this.limit();
    }

    /**
     * @description Counts a send: the keys it carried extend their streaks;
     * every other streak is broken.
     * @param {Set<String>|Array<String>} keys
     * @returns {SvRepeatGuard}
     * @category Counting
     */
    recordSend (keys) {
        const sent = new Set(keys);
        Array.from(this.counts().keys()).filter(key => !sent.has(key)).forEach(key => this.counts().delete(key));
        sent.forEach(key => this.counts().set(key, this.countOf(key) + 1));
        return this;
    }

    /**
     * @description Starts the keys over.
     * @param {Set<String>|Array<String>} keys
     * @returns {SvRepeatGuard}
     * @category Counting
     */
    forget (keys) {
        new Set(keys).forEach(key => this.counts().delete(key));
        return this;
    }

}.initThisClass());
