"use strict";

/**
 * @module library.node.json.lens
 */

/**
 * @class SvJsonTreeIndex
 * @extends ProtoClass
 * @classdesc
 * What the lenses of ONE synchronous render look up in a JSON node tree: a
 * node by its jsonId, and a node's parent. Each is one walk of the tree, made
 * when first asked for, instead of a walk for every reference: a standing view
 * with a dozen pinned nodes walked the whole session two dozen times for each
 * GM request (230 ms of a table worker, 2026-12-30).
 *
 * It does not notice changes to the tree. So hold it in a local variable for
 * one render, hand it to the lenses of that render, and let it go: never keep
 * it in a slot of the tree, nor across an await.
 *
 * Its answers are those of the plain searches (descendantWithJsonId, and the
 * first parent found breadth-first through lensChildNodes).
 */

(class SvJsonTreeIndex extends ProtoClass {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("root", null);
            slot.setSlotType("SvJsonIdNode");
        }
        {
            // Map<jsonId, node>, null until first asked for
            const slot = this.newSlot("nodesById", null);
            slot.setSlotType("Map");
        }
        {
            // Map<node, parent>, null until first asked for; the root has no entry
            const slot = this.newSlot("parents", null);
            slot.setSlotType("Map");
        }
    }

    static forRoot (root) {
        return this.clone().setRoot(root);
    }

    /**
     * @description The node root.descendantWithJsonId(jsonId) finds. An id
     * that is not in the index is searched for the plain way, so that a
     * missing node is reported by the same code as ever.
     * @param {String} jsonId
     * @returns {SvJsonIdNode|null}
     * @category Lookup
     */
    nodeWithJsonId (jsonId) {
        if (!this.nodesById()) {
            this.setNodesById(this.newNodesById());
        }
        return this.nodesById().get(jsonId) || this.root().descendantWithJsonId(jsonId);
    }

    newNodesById () {
        const index = new Map();
        try {
            this.root().addToJsonIdIndex(index, new Set());
        } catch (error) {
            // A broken node stops the plain search too, but only for ids past
            // it: those are not in the index, and fail in that search.
            console.warn(this.svType() + " indexed only " + index.size + " nodes: " + error.message);
        }
        return index;
    }

    /**
     * @description A node's parent in the JSON-visible tree (lensChildNodes).
     * @param {SvNode} node
     * @returns {SvNode|undefined} undefined for the root, and for a node that is not in the tree
     * @category Lookup
     */
    parentOf (node) {
        if (!this.parents()) {
            this.setParents(this.newParents());
            this.setNodesById(null); // the walk loads what was lazy, which the search by id then sees too
        }
        return this.parents().get(node);
    }

    /**
     * @description One breadth-first walk of the JSON-visible tree: the first
     * parent found wins, so a node reached twice is contained once.
     * @returns {Map}
     * @category Lookup
     */
    newParents () {
        const parents = new Map();
        const queue = [this.root()];
        const seen = new Set(queue);
        for (let i = 0; i < queue.length; i++) {
            const node = queue[i];
            const children = node.lensChildNodes ? node.lensChildNodes() : [];
            children.forEach((child) => {
                if (!seen.has(child)) {
                    seen.add(child);
                    parents.set(child, node);
                    queue.push(child);
                }
            });
        }
        return parents;
    }

}.initThisClass());
