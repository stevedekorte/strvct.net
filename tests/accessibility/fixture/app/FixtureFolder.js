"use strict";

/**
 * @class FixtureFolder
 * @extends SvStorableNode
 * @classdesc A plain list of titled tiles, for the accessibility checks.
 */
(class FixtureFolder extends SvStorableNode {

    initPrototypeSlots () {
    }

    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(true);
        this.setNodeCanAddSubnode(true);
    }

    addTitles (titles) {
        titles.forEach(title => this.addSubnode(FixtureFolder.clone().setTitle(title).setSubtitle("about " + title)));
        return this;
    }

}.initThisClass());
