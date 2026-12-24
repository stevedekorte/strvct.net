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
 * (minimum, maximum, a fixed list of valid values, and a maximum taken from
 * a sibling slot, Slot.setMaximumSlotName). A value already past a limit is
 * never moved against the sign of `by`: a current amount left above its
 * lowered maximum goes down by what is subtracted, and adding to it changes
 * nothing. What a change means, in what order changes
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
            owner.assertNumberFieldHolds(change);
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
        const after = this.numberAdjustedWithin(before, by, bounds, slot.declaredNumberBounds());
        this.assertNumberFieldAccepts(slot, after);
        return { field: slotName, before: before, after: after, by: by, bounds: bounds };
    }

    /**
     * @description before + by, stopped at the bounds without ever moving
     * against the sign of `by`. A stored value outside the DECLARED range
     * (saved before the limit was) that moves toward it lands inside it,
     * since a value outside it cannot be written.
     * @param {Number} before
     * @param {Number} by
     * @param {Object} bounds - { min, max } for this instance.
     * @param {Object} declared - { min, max } every instance shares.
     * @returns {Number}
     * @category Object Messages
     */
    numberAdjustedWithin (before, by, bounds, declared) {
        const sum = Number((before + by).toPrecision(14)); // 0.1 + 0.2 is 0.3
        if (by > 0) {
            return Math.max(before, declared.min, Math.min(bounds.max, sum));
        }
        if (by < 0) {
            return Math.min(before, declared.max, Math.max(bounds.min, sum));
        }
        return before;
    }

    assertNumberFieldAccepts (slot, n) {
        const values = slot.enforcedNumberValues();
        if (values && n !== slot.onInstanceGetValue(this) && !values.includes(n)) {
            throw new Error("'" + slot.name() + "' cannot be " + n + "; it takes only " + values.unique().join(", "));
        }
    }

    /**
     * @description Refuses to report a change the field did not keep.
     * @param {Object} change - From numberFieldChange, already written.
     * @category Object Messages
     */
    assertNumberFieldHolds (change) {
        const held = this.getSlot(change.field).onInstanceGetValue(this);
        if (held !== change.after) {
            throw new Error("'" + change.field + "' did not keep " + change.after + "; it is now " + held);
        }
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
        const applied = Number((change.after - change.before).toPrecision(14));
        const unapplied = this.unappliedPartOf(change, applied);
        return {
            did: change.field + " " + change.before + " → " + change.after + " (by " + change.by + (unapplied === 0 ? "" : "; " + applied + " applied") + ")",
            before: change.before, after: change.after, applied: applied, unapplied: unapplied,
            facts: this.adjustFacts(change, unapplied)
        };
    }

    /**
     * @description The part of a change a limit refused: 0, or a number with
     * the sign of `by`.
     * @param {Object} change
     * @param {Number} applied
     * @returns {Number}
     * @category Object Messages
     */
    unappliedPartOf (change, applied) {
        const rest = Number((change.by - applied).toPrecision(14));
        const isRounding = Math.abs(rest) < 1e-9;
        return isRounding || Math.sign(rest) !== Math.sign(change.by) ? 0 : rest;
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
