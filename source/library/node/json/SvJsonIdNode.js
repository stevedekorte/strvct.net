"use strict";

/**
 * @module library.node.fields.json
 * @class SvJsonIdNode
 * @extends SvSummaryNode
 * @classdesc Represents a JSON node that has a unique id used to identify it in JSON patches (so we can merga array patches properly).
 */
(class SvJsonIdNode extends SvSummaryNode {

    /**
     * @description Initializes the prototype slots.
     */
    initPrototypeSlots () {

        {
            /**
             * @member {String} jsonId
             * @description A unique id for this json node. We'll need this in order to merge json changes properly (e.g. items in arrays).
             * @category Identification
             */
            const slot = this.newSlot("jsonId", null);
            slot.setIsInJsonSchema(true);
            slot.setDescription("A unique id for this json node");
            slot.setSlotType("String");
            slot.setShouldStoreSlot(true);
            slot.setCanInspect(true);
            slot.setSyncsToView(true);
            slot.setShouldJsonArchive(true);
            slot.setDuplicateOp("copyValue");
        }

    }

    /**
     * @description Initializes the prototype.
     */
    initPrototype () {

    }

    /**
     * @description Performs final initialization steps.
     */
    finalInit () {
        super.finalInit();
        this.createJsonIdIfAbsent();
    }

    /**
     * @description Creates a JSON ID if it's absent.
     * @returns {SvJsonIdNode} The current instance.
     * @category Initialization
     */
    createJsonIdIfAbsent () {
        if (this.jsonId() === null) {
            this.createJsonId();
        }
        return this;
    }

    /**
     * @description Creates a new JSON ID.
     * @returns {SvJsonIdNode} The current instance.
     * @category Initialization
     */
    createJsonId () {
        assert(this.jsonId() === null);
        this.setJsonId(Object.newUuid());
        return this;
    }

    /**
     * @description A slot's default value was just created for this node: its
     * record lacked the slot (a slot added after the record was stored), or a
     * lazy slot's first access. When this node already has its id (it was
     * loaded), the default's ids are derived from it, so every load of the
     * same record makes the same ids — a random id would change on every load
     * until the document is saved again, which a catalog document read by
     * players never is. A node without an id yet (a new one) leaves the
     * default's random id as it is.
     * @param {Slot} slot
     * @param {Object} value - the default value
     * @category Initialization
     */
    didCreateDefaultValueForSlot (slot, value) {
        if (this.jsonId() !== null && value && value.deriveJsonIdsFrom) {
            value.deriveJsonIdsFrom(this.jsonId() + "/" + slot.name());
        }
    }

    /**
     * @description Gives this default value, and the defaults its own slots
     * were given, ids derived from `seed` (its owner's id and slot name).
     * Lazy slots not yet materialized get theirs on first access.
     * @param {String} seed
     * @returns {SvJsonIdNode} The current instance.
     * @category Initialization
     */
    deriveJsonIdsFrom (seed) {
        this.setJsonId(SvJsonIdNode.jsonIdForSeed(seed));
        this.thisPrototype().allSlotsMap().forEach(slot => {
            if (slot.isLazy() || !slot.finalInitProto()) {
                return;
            }
            const child = slot.onInstanceRawGetValue(this);
            if (child && child !== this && child.deriveJsonIdsFrom) {
                child.deriveJsonIdsFrom(this.jsonId() + "/" + slot.name());
            }
        });
        return this;
    }

    /**
     * @description A jsonId determined by `seed`: ten characters in the
     * alphabet Object.newUuid uses, from two 32-bit FNV-style hashes of it.
     * @param {String} seed
     * @returns {String}
     * @category Initialization
     */
    static jsonIdForSeed (seed) {
        const characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        let a = 0x811c9dc5;
        let b = 0x9e3779b9;
        for (let i = 0; i < seed.length; i++) {
            const c = seed.charCodeAt(i);
            a = Math.imul(a ^ c, 0x01000193) >>> 0;
            b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
            b = (b ^ (b >>> 15)) >>> 0;
        }
        let id = "";
        for (const h of [a, b]) {
            let n = h;
            for (let i = 0; i < 5; i++) {
                id += characters[n % 62];
                n = Math.floor(n / 62);
            }
        }
        return id;
    }

    /**
     * @description Assigns new unique JSON IDs to this node and all its JSON descendants.
     * @returns {SvJsonIdNode} The current instance.
     * @category Initialization
     */
    regenerateJsonIds () {
        this.setJsonId(Object.newUuid());
        if (this.shouldStoreSubnodes()) {
            this.subnodes().forEach(sn => this.regenerateJsonIdsOf(sn));
            return this;
        }
        // Every slot a copy carries (asJson writes), not only the AI-schema
        // ones — a cast voice is out of the schema but in the copy — and
        // read RAW: a lazy section still holding its loaded JSON is re-ided
        // in that JSON, where it stays lazy and inline. Through nextJsonDescendants
        // (raw schema slots only), lazy sections kept their ids: a spawned
        // creature shared 67 nested jsonIds with its bestiary prototype and
        // every sibling (2026-10-06). An absent section is left absent; made
        // later, it derives its id from this node's (didCreateDefaultValueForSlot).
        this.thisPrototype().slotsWithAnnotation("shouldJsonArchive", true).forEach(slot => {
            const raw = slot.onInstanceRawGetValue(this);
            if (raw instanceof SvLazyJsonRef) {
                raw.setJson(SvJsonIdNode.jsonWithFreshIds(raw.json()));
                this.didMutate();
            } else {
                this.regenerateJsonIdsOf(raw);
            }
        });
        return this;
    }

    regenerateJsonIdsOf (value) {
        if (value && typeof value.regenerateJsonIds === "function") {
            value.regenerateJsonIds();
        }
        return this;
    }

    /**
     * @description A deep copy of plain JSON with a fresh uuid for every
     * jsonId in it — how a lazy section's stored JSON is re-ided without
     * being materialized.
     * @param {*} json
     * @returns {*}
     * @category JSON
     */
    static jsonWithFreshIds (json) {
        if (Array.isArray(json)) {
            return json.map(v => this.jsonWithFreshIds(v));
        }
        if (json && typeof json === "object") {
            const out = {};
            Object.keys(json).forEach(k => {
                out[k] = (k === "jsonId" && typeof json[k] === "string") ? Object.newUuid() : this.jsonWithFreshIds(json[k]);
            });
            return out;
        }
        return json;
    }

    /**
     * @description Collects all jsonIds from this node and its JSON descendants into the given map.
     * @param {Map} idToNode - Map from jsonId to the node that owns it.
     * @returns {Map} The populated map.
     * @category Validation
     */
    collectJsonIds (idToNode = new Map()) {
        const id = this.jsonId();
        if (id !== null) {
            idToNode.set(id, this);
        }
        this.nextJsonDescendants().forEach(sn => {
            if (sn && sn.collectJsonIds) {
                sn.collectJsonIds(idToNode);
            }
        });
        return idToNode;
    }

    /**
     * @description Checks that no jsonIds are shared between this node's descendants and another node's descendants.
     * @param {SvJsonIdNode} otherNode - The other node tree to check against.
     * @throws {Error} If any shared jsonIds are found.
     * @returns {SvJsonIdNode} The current instance.
     * @category Validation
     */
    verifyNoSharedJsonIds (otherNode) {
        const ourIds = this.collectJsonIds();
        const theirIds = otherNode.collectJsonIds();
        const shared = [];
        ourIds.forEach((node, id) => {
            if (theirIds.has(id)) {
                shared.push(id);
            }
        });
        if (shared.length > 0) {
            throw new Error(this.svType() + " shares " + shared.length + " jsonId(s) with " + otherNode.svType() + ": " + shared.join(", "));
        }
        return this;
    }

    /**
     * @description Checks that no two descendants of this node share the same jsonId.
     * @throws {Error} If any duplicate jsonIds are found within this tree.
     * @returns {SvJsonIdNode} The current instance.
     * @category Validation
     */
    verifyNoDuplicateJsonIds () {
        const idToPath = new Map();
        const duplicates = [];
        this._collectJsonIdsWithPaths(idToPath, duplicates, [this.title()]);
        if (duplicates.length > 0) {
            throw new Error(this.svType() + " has " + duplicates.length + " duplicate jsonId(s): " + duplicates.join(", "));
        }
        return this;
    }

    /**
     * @description Helper to collect jsonIds with their paths for duplicate detection.
     * @param {Map} idToPath - Map from jsonId to the path where it was first seen.
     * @param {Array} duplicates - Array to collect duplicate jsonId strings.
     * @param {Array} path - Current path in the tree.
     * @category Validation
     * @private
     */
    _collectJsonIdsWithPaths (idToPath, duplicates, path) {
        const id = this.jsonId();
        if (id !== null) {
            if (idToPath.has(id)) {
                duplicates.push(id + " (at " + path.join("/") + " and " + idToPath.get(id) + ")");
            } else {
                idToPath.set(id, path.join("/"));
            }
        }
        this.nextJsonDescendants().forEach(sn => {
            if (sn && sn._collectJsonIdsWithPaths) {
                sn._collectJsonIdsWithPaths(idToPath, duplicates, path.concat([sn.title()]));
            }
        });
    }

    /**
     * @description Finds a descendant node (including self) with the given JSON ID.
     * @param {string} jsonId - The JSON ID to search for.
     * @returns {SvJsonNode|null} The descendant node with the matching JSON ID, or null if no such node is found.
     * @category Node Search
     */
    descendantWithJsonId (jsonId, path = "") {
        if (this.jsonId() === jsonId) {
            return this;
        }
        const newPath = path + "/" + this.jsonPathCompmentString();
        //console.log("[[" + newPath + "]] .descendantWithJsonId('" + jsonId + "') != '" + this.jsonId() + "'");

        const result = this.nextJsonDescendants().detectAndReturnValue(sn => {
            if (sn) {
                if (sn.isKindOf(SvPointerField)) {
                    sn = sn.nodeTileLink();
                }

                if (sn.isKindOf(SvNode)) {
                    if (sn.descendantWithJsonId) {
                        const result = sn.descendantWithJsonId(jsonId, newPath);
                        return result;
                    } else {
                        console.log(this.jsonPathCompmentString() + " descendant (", sn, ") does not have descendantWithJsonId method");
                    }
                }
            }
            return null;
        });
        return result;
    }

    /**
     * @description Adds this node and all under it to an index by jsonId: for
     * each id, the node descendantWithJsonId() finds, because both visit the
     * same nodes in the same order and the first one wins. Change them together.
     * @param {Map} index - jsonId → node
     * @param {Set} visited - nodes already walked: a second visit could add nothing
     * @returns {SvJsonIdNode} The current instance.
     * @category Node Search
     */
    addToJsonIdIndex (index, visited) {
        if (visited.has(this)) {
            return this;
        }
        visited.add(this);
        if (!index.has(this.jsonId())) {
            index.set(this.jsonId(), this);
        }
        this.addDescendantsToJsonIdIndex(index, visited);
        return this;
    }

    addDescendantsToJsonIdIndex (index, visited) {
        this.nextJsonDescendants().forEach(sn => {
            const node = sn && sn.isKindOf(SvPointerField) ? sn.nodeTileLink() : sn;
            if (sn && node.isKindOf(SvNode) && node.addToJsonIdIndex) {
                node.addToJsonIdIndex(index, visited);
            }
        });
    }

    /**
     * @description Finds any descendant node (including self) with the given JSON ID,
     * searching the FULL node graph — both navigable subnodes and JSON-schema slot
     * values — not just the JSON-schema subset walked by descendantWithJsonId(). This
     * reaches subtrees deliberately excluded from asJson(): e.g. a session's aiChat
     * (a subnode that is intentionally not in the JSON schema) and the message nodes
     * beneath it. Cycle-guarded so reference/pointer back-edges can't loop.
     * @param {string} jsonId - The JSON ID to search for.
     * @param {Set} [visited] - Internal cycle guard; nodes already visited.
     * @returns {SvNode|null} The matching node, or null if none is found.
     * @category Node Search
     */
    anyDescendantWithJsonId (jsonId, visited = new Set()) {
        if (visited.has(this)) {
            return null;
        }
        visited.add(this);

        if (this.jsonId() === jsonId) {
            return this;
        }

        // Union of navigable subnodes and JSON-schema slot values: the former
        // includes non-schema subnodes (e.g. aiChat), the latter includes
        // node-valued data slots that aren't subnodes. Duplicates are harmless
        // — the visited set dedupes on recursion.
        const candidates = this.subnodes().concat(this.nextJsonDescendants());
        return candidates.detectAndReturnValue(sn => {
            if (sn) {
                if (sn.isKindOf(SvPointerField)) {
                    sn = sn.nodeTileLink();
                }
                if (sn && sn.isKindOf(SvNode) && sn.anyDescendantWithJsonId) {
                    return sn.anyDescendantWithJsonId(jsonId, visited);
                }
            }
            return null;
        });
    }

    descendantWithJsonIdOrThrow (jsonId, path = "") {
        const result = this.descendantWithJsonId(jsonId, path);
        if (!result) {
            throw new Error("Descendant with jsonId: " + jsonId + " not found");
        }
        return result;
    }

    // -- multiple descendants --

    descendantsWithJsonIds (jsonIds) {
        return jsonIds.map(jsonId => this.descendantWithJsonId(jsonId));
    }

    descendantsWithJsonIdsOrThrow (jsonIds) {
        return jsonIds.map(jsonId => this.descendantWithJsonIdOrThrow(jsonId));
    }

    // -- json path completion --

    jsonPathCompmentString () {
        return this.svType() + ":" + this.title() + ":" + this.jsonId();
    }

    nextJsonDescendants () {
        let target = this;
        assert(!target.isKindOf(SvPointerField), "target is a pointer field");
        /*
        if (target.isKindOf(SvPointerField)) {
            target = target.nodeTileLink();
        }
        */

        if (target.shouldStoreSubnodes()) {
            return target.subnodes();
        }

        return target.jsonSchemaSlotValues();
    }

    jsonSchemaSlotValues () {
        return this.thisClass().jsonSchemaSlots().map(slot => slot.onInstanceRawGetValue(this));
    }


    // DEPRECATED METHODS

    json () {
        throw new Error("json() deprecated - use serializeToJson instead");
    }

    static fromJsonArchive (/*json*/) {
        throw new Error("fromJsonArchive deprecated - use cloneDeserializeFromJson instead");
    }

    setJsonArchive (/*json*/) {
        throw new Error("setJsonArchive deprecated - use deserializeFromJson instead");
    }

    jsonArchive () {
        throw new Error("jsonArchive() deprecated - use serializeToJson instead");
    }

    serializeToJsonString (filterName, jsonPathComponents = []) {
        return JSON.stableStringifyWithStdOptions(this.serializeToJson(filterName, jsonPathComponents), null, 4); // will default to isInJsonSchema slots
    }


    // ==============================================

    // UNIMPLEMENTED METHODS

    // --- serialization ---

    deserializeFromJson (json, filterName, pathComponents = []) {
        throw new Error("deserializeFromJson not implemented for " + this.svType() + " at path: " + pathComponents.join("/"));
    }

    asJsonString () { // deprecate soon?
        throw new Error("asJsonString deprecated - use serializeToJsonString instead");
    }

    setJson (json) {
        return this.deserializeFromJson(json, null, []);
    }

    asJson () {
        return this.serializeToJson(null, []);
    }


    // --- renamed classes in JSON ---

    /**
     * @description Canonical map of old class name -> new class name for JSON
     * deserialization. Populated by SvObjectPool.addClassNameConversion, so
     * ClassRenames.json stays the single registration point.
     *
     * Record loading has always applied these (SvObjectPool.classForName), but
     * JSON deserialization did not: a _type naming a renamed class resolved to
     * nothing, and the caller silently produced null. That is a boot-breaking
     * asymmetry, because cloud documents, catalog docs and Copy-JSON exports
     * all carry _type and long outlive a rename.
     * @returns {Map}
     * @category JSON
     */
    static jsonTypeRenameMap () {
        if (!this._jsonTypeRenameMap) {
            this._jsonTypeRenameMap = new Map();
        }
        return this._jsonTypeRenameMap;
    }

    /**
     * @param {String} oldName
     * @param {String} newName
     * @category JSON
     */
    static addJsonTypeRename (oldName, newName) {
        this.jsonTypeRenameMap().set(oldName, newName);
        return this;
    }

    /**
     * @description Resolve a JSON _type to a class, following renames. Returns
     * undefined when the name is unknown — callers MUST handle that rather than
     * pass the result on, since a null node in a subnodes array surfaces much
     * later as an unrelated crash.
     * @param {String} className
     * @returns {Function|undefined}
     * @category JSON
     */
    static classForJsonType (className) {
        if (!className) {
            return undefined;
        }
        const direct = SvGlobals.get(className);
        if (direct) {
            return direct;
        }
        const newName = SvJsonIdNode.jsonTypeRenameMap().get(className);
        return newName ? SvGlobals.get(newName) : undefined;
    }

    /*
    // TODO: add AiJson support
    asAiJson () {
        return this.serializeToJson("Ai", []);
    }

    setAiJson (json) {
        return this.deserializeFromJson(json, "Ai", []);
    }
    */

}.initThisClass());
