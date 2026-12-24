"use strict";

/**
 * @class FixtureApp
 * @extends SvApp
 * @classdesc The app the accessibility checks run against.
 */
(class FixtureApp extends SvApp {

    static initClass () {
        this.setIsSingleton(true);
    }

    initPrototypeSlots () {
        {
            const slot = this.overrideSlot("model", null);
            slot.setSlotType("FixtureModel");
        }
    }

    initPrototype () {
        this.setName("Fixture");
    }

}.initThisClass());
