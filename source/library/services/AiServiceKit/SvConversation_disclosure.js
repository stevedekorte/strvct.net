"use strict";

/**
 * @class SvConversation_disclosure
 * @extends SvConversation
 * @classdesc Progressive Disclosure at the conversation: while a response is
 * shown only as far as it has been spoken (SvAiParsedResponseMessage
 * _disclosure.js), the messages after it — a roll request, a choice, the
 * next response of the turn — wait to be shown until it finishes, so the
 * voice reaches "roll for initiative" before the roll does. Nothing is
 * hidden from the model: the conversation only reports held messages not
 * visible as its subnodes (subnodeIsVisible), which every view of it asks —
 * whatever a message's own isVisible() override does.
 */

(class SvConversation_disclosure extends SvConversation {

    initPrototypeSlots_disclosure () {
        {
            const slot = this.newSlot("disclosingMessage", null); // the first message disclosing now: those after it wait
            slot.setSlotType("SvNode");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("replyMark", 0); // counts replies finished or shown whole (subviewsScrollReplyMark); not stored
            slot.setSlotType("Number");
        }
        {
            const slot = this.newSlot("shownWaiters", null); // Map: message → [promise], resolved when it stops being held
            slot.setSlotType("Map");
            slot.setAllowsNullValue(true);
        }
    }

    /**
     * @description Resolves when a message is no longer held behind a
     * disclosing response (at once if it is not held now) — for what should
     * happen when the reader reaches it, such as a roll's dice.
     * @param {SvConversationMessage} message
     * @returns {Promise}
     * @category Disclosure
     */
    asyncWaitUntilNotHeld (message) {
        if (!this.isHeldBehindDisclosure(message)) {
            return Promise.resolve();
        }
        if (!this.shownWaiters()) {
            this.setShownWaiters(new Map());
        }
        const promise = Promise.clone();
        const waiters = this.shownWaiters();
        waiters.set(message, (waiters.get(message) || []).concat([promise]));
        return promise;
    }

    resolveShownWaiters () {
        const waiters = this.shownWaiters();
        if (!waiters) {
            return;
        }
        Array.from(waiters.keys()).filter(m => !this.isHeldBehindDisclosure(m)).forEach(m => {
            waiters.get(m).forEach(promise => promise.callResolveFunc());
            waiters.delete(m);
        });
    }

    /**
     * @description A message started or stopped disclosing: keeps the first
     * disclosing message, and refreshes the views so held messages appear
     * when it ends.
     * @param {SvConversationMessage} message
     * @category Disclosure
     */
    onMessageDisclosureChanged (message) {
        const current = this.disclosingMessage();
        if (message.isDisclosing() && !current) {
            this.setDisclosingMessage(message);
        } else if (!message.isDisclosing()) {
            this.noteReplyShownWhole();
        }
        if (!message.isDisclosing() && current === message) {
            this.setDisclosingMessage(this.messages().find(m => m !== message && m.isDisclosing && m.isDisclosing()) || null);
        }
        this.resolveShownWaiters();
        this.didUpdateNode();
        return this;
    }

    /**
     * @description A reply finished or was shown whole (its disclosure ended,
     * or it completed): the view-side mark changes.
     * @returns {SvConversation}
     * @category Disclosure
     */
    noteReplyShownWhole () {
        this.setReplyMark(this.replyMark() + 1);
        return this;
    }

    /**
     * @description A view-side hint: changes when a reply finishes or is shown whole.
     * @returns {Number}
     * @category Disclosure
     */
    subviewsScrollReplyMark () {
        return this.replyMark();
    }

    /**
     * @description A view-side hint: a response is being disclosed now, and
     * has shown something (a response starts disclosing when it is created,
     * empty, while the reply has not arrived yet).
     * @returns {Boolean}
     * @category Disclosure
     */
    subviewsScrollIsRevealing () {
        const disclosing = this.disclosingMessage();
        return disclosing !== null && disclosing.disclosedThrough() >= 0;
    }

    /**
     * @description Whether a message waits for a response before it that is
     * still being disclosed.
     * @param {SvConversationMessage} message
     * @returns {Boolean}
     * @category Disclosure
     */
    isHeldBehindDisclosure (message) {
        const disclosing = this.disclosingMessage();
        if (!disclosing || disclosing === message) {
            return false;
        }
        const messages = this.messages();
        const at = messages.indexOf(disclosing);
        return at !== -1 && messages.indexOf(message) > at;
    }

    /**
     * @description A message shows unless it waits behind a disclosing
     * response, then as it says itself.
     * @param {SvConversationMessage} aMessage
     * @returns {Boolean}
     * @category Disclosure
     */
    subnodeIsVisible (aMessage) {
        return !this.isHeldBehindDisclosure(aMessage) && aMessage.isVisible();
    }

    /**
     * @description Shows every disclosing response in full (the setting was
     * turned off, or the session went quiet).
     * @category Disclosure
     */
    revealAllDisclosures () {
        this.messages().forEach(m => {
            if (m.isDisclosing && m.isDisclosing()) {
                m.revealAll();
            }
        });
        return this;
    }

}.initThisCategory());
