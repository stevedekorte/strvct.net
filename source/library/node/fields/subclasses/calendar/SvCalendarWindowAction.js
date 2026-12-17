"use strict";

/**
 * @module library.node.fields.subclasses.calendar
 */

/**
 * @class SvCalendarWindowAction
 * @extends SvActionField
 * @classdesc A button in SvCalendarDateField's years window ("Earlier
 * years", "Later years", "Today"): an action, not a value, so tapping it
 * acts and nothing is picked. It fills its row of the grid.
 */
(class SvCalendarWindowAction extends SvActionField {

    /**
     * @description A button calling a method of the date field.
     * @param {SvCalendarDateField} field
     * @param {String} title
     * @param {String} methodName
     * @returns {SvCalendarWindowAction}
     * @category Making
     */
    static newFor (field, title, methodName) {
        const action = this.clone();
        action.setTitle(title);
        action.setTarget(field);
        action.setMethodName(methodName);
        return action;
    }

    initPrototype () {
        this.setShouldStore(false);
        this.setCanDelete(false);
    }

    /**
     * @description Fills the rest of its row in the window's grid.
     * @returns {Boolean}
     * @category Layout
     */
    nodeSpansGridRow () {
        return true;
    }

}.initThisClass());
