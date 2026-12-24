"use strict";

/**
 * @class FixtureModel
 * @extends SvModel
 * @classdesc The accessibility fixture's content.
 */
(class FixtureModel extends SvModel {

    initPrototypeSlots () {
    }

    initPrototype () {
        this.setTitle("Fixture");
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(true);
    }

    async setup () {
        if (this.subnodeCount() === 0) {
            this.addSubnode(FixtureFolder.clone().setTitle("Folder").addTitles(["One", "Two", "Three"]));
            this.addSubnode(FixtureFolder.clone().setTitle("Empty"));
            this.addSubnode(FixtureFields.clone().setTitle("Fields"));
        }
        return this;
    }

}.initThisClass());
