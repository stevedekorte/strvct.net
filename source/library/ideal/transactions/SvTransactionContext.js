"use strict";

/**
 * @module library.ideal.transactions
 * @class SvTransactionContext
 * @extends ProtoClass
 * @classdesc The one place the runtime's hooks ask "is a transaction open, and
 * what should I tell it?" (Plans/Client Transactions). A context stack: the
 * outermost `pool.transaction(fn)` opens the transaction, a nested call on the
 * same pool joins it. Every hook is a no-op when no transaction is open — one
 * static read.
 *
 * Hooks that call in here:
 *   snapshotObjectIfNeeded      ProtoClass.setSlotValue, SvNode.setParentNode / setSubnodes
 *   snapshotCollectionIfNeeded  Object_mutation.willMutate (every hooked collection method)
 *   noteAllocated               ProtoClass.clone (SvNode kinds), before init
 *   noteLoaded                  SvObjectPool.objectForRecord, Slot.onInstanceMaterializeLazyJson
 *   noteEnrolled                SvObjectPool.addActiveObject
 *   noteScheduledAction / notePostedNote / noteTimeout   the three queues
 *   assertNoneOpen              app-owned effect queues and observed-slot rebinding
 */
(class SvTransactionContext extends ProtoClass {

    static stack () {
        if (!this._stack) {
            this._stack = [];
        }
        return this._stack;
    }

    /**
     * @description The open transaction, or null.
     * @returns {SvTransaction|null}
     * @category Context
     */
    static current () {
        const stack = this.stack();
        return stack.length > 0 ? stack[stack.length - 1] : null;
    }

    static push (transaction) {
        this.stack().push(transaction);
        return this;
    }

    static pop (transaction) {
        const stack = this.stack();
        assert(stack[stack.length - 1] === transaction, "transaction context stack out of order");
        stack.pop();
        return this;
    }

    /**
     * @description The flags (Plans/Client Transactions, M2). The first two
     * are on by default since 2026-11-30, after two playtests; turning one
     * off falls back to the old non-atomic path. refusesEffects stays off
     * (effects are warned about, not refused).
     *   patchesUseTransactions     applyJsonPatches runs a batch in the root's
     *                              pool transaction, rolling back whole on any failure
     *   toolCallsUseTransactions   a synchronous tool method runs in its
     *                              target's pool transaction (SvToolCall.makeCall)
     *   refusesEffects             an effect started inside a transaction
     *                              poisons it and throws, instead of a warning
     * @category Flags
     */
    static initClass () {
        this.newClassSlot("patchesUseTransactions", true);
        this.newClassSlot("toolCallsUseTransactions", true);
        this.newClassSlot("refusesEffects", false);
    }

    /**
     * @description Runs fn as code that is not part of the open transaction:
     * what it changes is not captured and what it queues is not cancelled. For
     * loads (a window of a collection), and for a tool call reporting its
     * outcome, which must survive the rollback of what the call did. Without
     * an open transaction it just runs fn.
     * @param {Function} fn - synchronous
     * @returns {*} fn's result
     * @category Context
     */
    static runOutside (fn) {
        const transaction = this.current();
        if (!transaction) {
            return fn();
        }
        transaction.suspend();
        try {
            return fn();
        } finally {
            transaction.resume();
        }
    }

    /**
     * @description Whether a change made now would be captured by an open
     * transaction.
     * @returns {Boolean}
     * @category Context
     */
    static isCapturing () {
        const transaction = this.current();
        return !!(transaction && transaction.isCapturing());
    }

    /**
     * @description Called by the funnels that start I/O (requests, blob and
     * record writes, shared-promise runs): inside a transaction the effect
     * cannot be rolled back. Warns and records it; with refusesEffects it
     * poisons the transaction and throws instead. The runtime half of the
     * setter-hook audit: playtests show which hooks start I/O.
     * @param {String} what - the effect, for the message
     * @category Guards
     */
    static noteEffect (what) {
        if (!this.isCapturing()) {
            return;
        }
        if (this.refusesEffects()) {
            this.assertNoneOpen(what);
        }
        this.current().noteEffect(what);
    }

    // --- hooks ---

    static snapshotObjectIfNeeded (anObject) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing() && this.isModelObject(anObject)) {
            transaction.snapshotObject(anObject);
        }
    }

    /**
     * @description Transactions are a model concern: only SvNode kinds are
     * captured. Sync actions, notifications, observations, requests and views
     * set slots too, but are never tracked or restored.
     * @category Hooks
     */
    static isModelObject (anObject) {
        return typeof SvNode !== "undefined" && anObject instanceof SvNode;
    }

    static snapshotCollectionIfNeeded (aCollection) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing()) {
            transaction.snapshotCollection(aCollection);
        }
    }

    static noteAllocated (anObject) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing()) {
            transaction.allocatedObjects().add(anObject);
        }
    }

    static noteLoaded (anObject) {
        const transaction = this.current();
        if (transaction) {
            transaction.loadedObjects().add(anObject);
            transaction.allocatedObjects().delete(anObject);
        }
    }

    static noteEnrolled (anObject, aPool) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing() && aPool === transaction.pool()) {
            transaction.createdObjects().add(anObject);
        }
    }

    static noteScheduledAction (anAction) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing()) {
            transaction.taggedActions().add(anAction);
        }
    }

    static notePostedNote (aNote) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing()) {
            transaction.taggedNotes().add(aNote);
        }
    }

    static noteTimeout (anOwner, aTimeoutId) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing()) {
            transaction.taggedTimeouts().push([anOwner, aTimeoutId]);
        }
    }

    /**
     * @description Guards an operation that a transaction cannot undo (an
     * app-owned effect queue, rebinding an observed slot): when a transaction is
     * open it is marked rollback-only FIRST — a caller's try/catch may swallow
     * the throw — and then refused.
     * @param {String} what - the refused operation, for the message
     * @category Guards
     */
    static assertNoneOpen (what) {
        const transaction = this.current();
        if (transaction && transaction.isCapturing()) {
            transaction.setIsRollbackOnly(true);
            throw new Error(what + " is not allowed inside a transaction (it cannot be rolled back); the transaction will roll back");
        }
    }

}.initThisClass());
