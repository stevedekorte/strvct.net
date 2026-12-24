"use strict";

/**
 * @module library.node.json.patches
 */

/**
 * @class SvJsonGroup_adjust
 * @extends SvJsonGroup
 * @classdesc Category giving every JSON group the AI object message
 * `adjust`: change a number field by an amount, kept within the field's
 * limits.
 *
 *     sendObjectMessage({ target: "<hit points' jsonId>",
 *         message: { method: "adjust", args: { field: "currentHitPoints", by: -7 } } })
 *     → { did: "currentHitPoints 5 → 0 (by -7; -5 applied)", before: 5, after: 0,
 *         applied: -5, unapplied: -2, facts: [ … ] }
 *
 * It knows no rules, only arithmetic and the limits a slot declares
 * (minimum, maximum, and a maximum taken from a sibling slot,
 * Slot.setMaximumSlotName). What a change means, in what order changes
 * apply and what follows from the part a limit refused belongs to the
 * caller, which for an AI is its prompt.
 *
 * Over a patch it has two advantages: the change is relative, so an edit
 * made between the AI's read and its write is not overwritten, and the
 * answer says how much of the change a limit refused.
 *
 * The write is a JSON patch (applyJsonPatches), so it is checked, joins the
 * caller's transaction and reaches other players as any patch does, and it
 * reaches exactly the fields a patch can: number slots in the JSON schema.
 */

(class SvJsonGroup_adjust extends SvJsonGroup {

    initPrototype_adjust () {
        const m = this.methodNamed("adjust");
        m.setCallableBy(["ai"]); // an AI object message
        m.setDescription("Changes a number field by an amount, kept within the field's limits. No game rules: it adds and clamps, and answers the value before and after and any part of the change a limit refused (unapplied). Use it in place of patching a total you computed.");
        m.addParameter("field", "string", "The number field: its name on this object, or a slash-separated path to it from this object (e.g. combat/stats/hitPoints/currentHitPoints).");
        m.addParameter("by", "number", "The amount to add; negative to subtract.");
        m.setReturnTypes(["object"]);
    }

    /**
     * @description Object message: adds `by` to a number field, clamped to
     * its limits, and answers what happened. Throws (the call is refused,
     * nothing written) when the field is not a number field of this object
     * or of an object inside it.
     * @param {Object} args - { field, by }
     * @returns {Object} { did, before, after, applied, unapplied, facts }
     * @category Object Messages
     */
    adjust (args) {
        const segments = this.adjustFieldSegments(args.field);
        const owner = this.adjustFieldOwner(segments);
        const change = owner.numberFieldChange(segments[segments.length - 1], args.by);
        if (change.after !== change.before) {
            this.applyJsonPatches([{ op: "replace", path: "/" + segments.join("/"), value: change.after }]);
        }
        return owner.adjustResult(change);
    }

    adjustFieldSegments (field) {
        const segments = String(field).split("/").filter(s => s.length > 0);
        if (segments.length === 0) {
            throw new Error("'field' is empty; give a number field's name, or a path to it from this object");
        }
        return segments;
    }

    /**
     * @description The group holding the field the segments end in: this
     * group, or the group the path before the last segment leads to.
     * @param {Array<String>} segments
     * @returns {SvJsonGroup}
     * @category Object Messages
     */
    adjustFieldOwner (segments) {
        const owner = segments.length === 1 ? this : this.nodeAtPath(segments.slice(0, -1));
        if (!owner || !Type.isFunction(owner.numberFieldChange)) {
            throw new Error("'" + segments.slice(0, -1).join("/") + "' does not lead to an object with fields");
        }
        return owner;
    }

    /**
     * @description The change adding `by` to a number field makes, clamped
     * to the field's limits. Writes nothing.
     * @param {String} slotName
     * @param {Number} by
     * @returns {{field: String, before: Number, after: Number, by: Number, bounds: Object}}
     * @category Object Messages
     */
    numberFieldChange (slotName, by) {
        const slot = this.numberFieldSlotNamed(slotName);
        const before = slot.onInstanceGetValue(this);
        const bounds = slot.numberBoundsOn(this);
        const after = Math.min(bounds.max, Math.max(bounds.min, before + by));
        return { field: slotName, before: before, after: after, by: by, bounds: bounds };
    }

    numberFieldSlotNamed (slotName) {
        const slot = this.getSlot(slotName);
        if (!slot || !slot.isInJsonSchema() || slot.slotType() !== "Number" || !Type.isNumber(slot.onInstanceGetValue(this))) {
            throw new Error("'" + slotName + "' is not a number field of " + this.svType() + " (its number fields: " + this.numberFieldNames().join(", ") + ")");
        }
        return slot;
    }

    numberFieldNames () {
        return this.thisClass().jsonSchemaSlots().filter(s => s.slotType() === "Number").map(s => s.name());
    }

    /**
     * @description The message's answer for a change.
     * @param {Object} change - From numberFieldChange.
     * @returns {Object}
     * @category Object Messages
     */
    adjustResult (change) {
        const applied = change.after - change.before;
        const unapplied = change.by - applied;
        return {
            did: change.field + " " + change.before + " → " + change.after + " (by " + change.by + (unapplied === 0 ? "" : "; " + applied + " applied") + ")",
            before: change.before, after: change.after, applied: applied, unapplied: unapplied,
            facts: this.adjustFacts(change, unapplied)
        };
    }

    adjustFacts (change, unapplied) {
        const facts = [change.field + " is now " + change.after + " (limits " + this.boundsDescription(change.bounds) + ")"];
        if (unapplied !== 0) {
            const limit = unapplied < 0 ? "minimum " + change.bounds.min : "maximum " + change.bounds.max;
            facts.push(unapplied + " of the change went past the " + limit + " and was not applied");
        }
        return facts;
    }

    boundsDescription (bounds) {
        const side = (n) => Number.isFinite(n) ? String(n) : "none";
        return "min " + side(bounds.min) + ", max " + side(bounds.max);
    }

}.initThisCategory());
