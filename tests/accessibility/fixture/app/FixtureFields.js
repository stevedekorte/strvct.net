"use strict";

/**
 * @class FixtureFields
 * @extends SvStorableNode
 * @classdesc One field of each common kind, for the accessibility checks.
 */
(class FixtureFields extends SvStorableNode {

    initPrototypeSlots () {
        this.newFieldSlot("fullName", "Ada", "String");
        this.newFieldSlot("age", 36, "Number").setMinimum(0).setMaximum(150);
        this.newFieldSlot("isMember", true, "Boolean");
        this.newFieldSlot("color", "red", "String").setValidValues(["red", "green", "blue"]);
        this.newFieldSlot("isLocked", "fixed", "String").setCanEditInspection(false);
        this.newFieldSlot("greet", null, "Action").setLabel("Greet").setActionMethodName("doGreet");
    }

    newFieldSlot (name, value, typeName) {
        const slot = this.newSlot(name, value);
        slot.setSlotType(typeName);
        slot.setIsSubnodeField(true);
        slot.setSyncsToView(true);
        return slot;
    }

    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
    }

    doGreet () {
        return this;
    }

}.initThisClass());
