#!/usr/bin/env node

"use strict";

/**
 * Headless test: each class remembers which of its slots need work when an
 * instance is created (ProtoClass.slotsNeedingSetup), and works the list out
 * again when a slot or one of its settings changes.
 *
 *   1. For every loaded class, the list leaves out only slots with nothing to do.
 *   2. Every kind of change made after an instance exists reaches the next instance.
 *
 * Usage (from the strvct root):
 *   node tests/headless/TestSlotsNeedingSetup.js
 */

const path = require("path");
const { pathToFileURL } = require("url");

const strvctRoot = path.join(__dirname, "..", "..");
process.chdir(strvctRoot);

let pass = 0, fail = 0;
const check = (c, m) => {
    if (c) {
        pass++;
        console.log("  \x1b[32m✓\x1b[0m " + m);
    } else {
        fail++;
        console.log("  \x1b[31m✗\x1b[0m " + m);
    }
};

async function boot () {
    const bootFile = (p) => import(pathToFileURL(path.join(strvctRoot, p)).href);
    await bootFile("source/boot/SvGlobals.js");
    await bootFile("source/boot/SvPlatform.js");
    await bootFile("source/boot/StrvctFile.js");
    await bootFile("source/boot/SvBootLoader.js");
    SvGlobals.get("SvBootLoader")._bootPath = "source/boot";
    await SvGlobals.get("SvBootLoader").asyncRun();
}

const names = (slots) => slots.map(slot => slot.name()).join(",");

/** Registers the class and answers it as the framework knows it. */
function defineClass (aClass) {
    aClass.initThisClass();
    return SvGlobals.get(aClass.name);
}

function testEveryClass () {
    console.log("\nEvery loaded class");
    let classCount = 0, slotCount = 0, skipped = 0;
    const wrong = [];
    Object.values(SvGlobals.globals()).forEach(aClass => {
        const proto = typeof aClass === "function" ? aClass.prototype : null;
        if (!proto || typeof proto.slotsNeedingSetup !== "function" || !Object.hasOwn(proto, "_allSlotsMap")) {
            return;
        }
        classCount++;
        const setup = proto.slotsNeedingSetup();
        proto.allSlotsMap().forEach(slot => {
            slotCount++;
            // read the settings themselves, not the needs…() methods under test
            const init = !!slot._initProto;
            const finalInit = !!(slot._finalInitProto || slot._isSubnode || slot._isSubnodeField);
            if (setup.init.includes(slot) !== init || setup.finalInit.includes(slot) !== finalInit) {
                wrong.push(aClass.name + "." + slot.name());
            }
            if (!init && !finalInit) {
                skipped++;
            }
        });
    });
    check(classCount > 300, classCount + " classes looked at");
    check(wrong.length === 0, "lists match the slots' settings" + (wrong.length ? ": " + wrong.slice(0, 5).join(" ") : ""));
    check(skipped > slotCount / 2, skipped + " of " + slotCount + " slots need no setup");
}

function testChanges () {
    console.log("\nChanges after an instance exists");
    const ProtoClass = SvGlobals.get("ProtoClass");

    const Part = defineClass(class TestSetupPart extends ProtoClass {
        initPrototypeSlots () { }
    });
    const Host = defineClass(class TestSetupHost extends ProtoClass {
        initPrototypeSlots () {
            ["a", "b", "c", "plain"].forEach(name => this.newSlot(name, null).setSlotType("Object"));
            this.slotNamed("a").setInitProto(Part);
        }
        slotNamed (name) {
            return this.getSlot(name);
        }
    });
    const Child = defineClass(class TestSetupChild extends Host {
        initPrototypeSlots () { }
    });

    const isPart = (v) => v instanceof Part;
    const first = Host.clone(), firstChild = Child.clone();
    check(isPart(first.a()) && isPart(firstChild.a()), "initProto slot is filled, in a subclass too");
    check(first.a() !== Host.clone().a(), "each instance gets its own value");
    check(first.b() === null && first.plain() === null, "slots with nothing to do are left alone");

    const remembered = Host.prototype.slotsNeedingSetup();
    Host.clone();
    check(Host.prototype.slotsNeedingSetup() === remembered, "the list is kept while nothing changes");

    Host.prototype.getSlot("b").setFinalInitProto(Part);
    check(isPart(Host.clone().b()), "setFinalInitProto reaches the next instance");
    check(isPart(Child.clone().b()), "…and the next instance of a subclass");

    Host.prototype.getSlot("c").setInitProto(Part);
    check(isPart(Host.clone().c()), "setInitProto reaches the next instance");
    Host.prototype.getSlot("c").setInitProto(null);
    check(Host.clone().c() === null, "…and so does clearing it");

    const override = Child.prototype.overrideSlot("a", null);
    check(isPart(Child.clone().a()), "an overridden slot keeps the copied initProto");
    override.setInitProto(null);
    check(Child.clone().a() === null, "an override in a subclass is used there");
    check(isPart(Host.clone().a()), "…and not in its parent");

    (class TestSetupHost_extras extends Host {
        initPrototypeSlots_extras () {
            const slot = this.newSlot("extra", null);
            slot.setSlotType("Object");
            slot.setFinalInitProto(Part);
        }
    }).initThisCategory();
    check(isPart(Host.clone().extra()), "a category's slot reaches the next instance");
    check(names(Host.prototype.slotsNeedingSetup().finalInit) === "b,extra", "slots stay in the order they were declared");
}

function testSubnodeSlots () {
    console.log("\nSubnode and field slots");
    const Node = SvGlobals.get("SvStorableNode");
    const Host = defineClass(class TestSetupNode extends Node {
        initPrototypeSlots () {
            ["field", "child"].forEach(name => this.newSlot(name, null).setSlotType("SvNode"));
            this.getSlot("child").setFinalInitProto(SvNode);
        }
        initPrototype () {
            this.setShouldStoreSubnodes(false);
        }
    });
    check(Host.clone().subnodeCount() === 0, "no subnodes to begin with");
    Host.prototype.getSlot("child").setIsSubnode(true);
    check(Host.clone().subnodeCount() === 1, "setIsSubnode reaches the next instance");
    Host.prototype.getSlot("field").setIsSubnodeField(true);
    check(Host.clone().subnodeCount() === 2, "setIsSubnodeField reaches the next instance");
}

async function main () {
    await boot();
    testEveryClass();
    testChanges();
    testSubnodeSlots();
    console.log("\nPassed: " + pass + "  Failed: " + fail);
    process.exit(fail === 0 ? 0 : 1);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
