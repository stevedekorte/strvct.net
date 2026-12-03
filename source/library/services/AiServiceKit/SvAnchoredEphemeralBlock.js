"use strict";

/**
 * @module library.services.AiServiceKit
 */

/**
 * @class SvAnchoredEphemeralBlock
 * @extends ProtoClass
 * @classdesc A never-stored block of request content that stays where it was
 * first placed — immediately after one stored message — for as long as its
 * text is unchanged, so every later request carries the same bytes at the
 * same position and a provider's prefix cache covers it. When the text
 * changes, or its anchor message leaves the request (filed, rewritten), the
 * conversation drops it and places a fresh one after the newest stored
 * message. There is only ever one, and it is always current.
 *
 * Held in memory only (SvAiConversation.anchoredEphemeralBlock): after a
 * reload there is none, and the block is simply placed fresh.
 *
 * The request dicts it reads carry the local field `localMessageId` (set by
 * SvAiConversation.composeJsonHistory, stripped before send by
 * SvAiRequest.stripLocalMessageFields).
 */
(class SvAnchoredEphemeralBlock extends ProtoClass {

    initPrototypeSlots () {
        {
            const slot = this.newSlot("text", "");
            slot.setSlotType("String");
        }
        {
            const slot = this.newSlot("anchorMessageId", null); // the stored message the block follows; null: at the end
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("placementCount", 0); // requests composed with this block in place
            slot.setSlotType("Number");
        }
    }

    /**
     * @description A new block holding the text, anchored after the newest
     * stored message among the request dicts.
     * @param {String} text
     * @param {Array<Object>} messages - the request's stored message dicts
     * @returns {SvAnchoredEphemeralBlock}
     * @category Placement
     */
    static withTextAfterNewestStoredIn (text, messages) {
        const stored = messages.filter(m => Type.isString(m.localMessageId));
        const newest = stored.length ? stored[stored.length - 1] : null;
        return this.clone().setText(text).setAnchorMessageId(newest ? newest.localMessageId : null);
    }

    /**
     * @description Whether this block can stay where it is in a request that
     * would show this text: the text is unchanged and its anchor message is
     * still in the request.
     * @param {String} text
     * @param {Array<Object>} messages
     * @returns {Boolean}
     * @category Placement
     */
    isValidFor (text, messages) {
        return this.text() === text && this.anchorIndexIn(messages) !== -1;
    }

    /**
     * @param {Array<Object>} messages
     * @returns {Number} the anchor message's index, or -1
     * @category Placement
     */
    anchorIndexIn (messages) {
        const id = this.anchorMessageId();
        return id === null ? -1 : messages.findIndex(m => m.localMessageId === id);
    }

    /**
     * @param {Array<Object>} messages
     * @returns {Number} where the block goes: right after its anchor, else at the end
     * @category Placement
     */
    insertionIndexIn (messages) {
        const index = this.anchorIndexIn(messages);
        return index === -1 ? messages.length : index + 1;
    }

    /**
     * @description Whether stored messages follow the block's anchor, so the
     * block sits inside the history rather than at its end.
     * @param {Array<Object>} messages
     * @returns {Boolean}
     * @category Placement
     */
    isFollowedByStoredMessagesIn (messages) {
        const index = this.anchorIndexIn(messages);
        return index !== -1 && messages.slice(index + 1).some(m => m.isEphemeral !== true);
    }

    /**
     * @description Records that a request is being composed with the block in place.
     * @returns {SvAnchoredEphemeralBlock}
     * @category Placement
     */
    notePlaced () {
        this.setPlacementCount(this.placementCount() + 1);
        return this;
    }

    /**
     * @description Whether an earlier request already carried the block,
     * unchanged, where it is now: its bytes are in that request's cached
     * prefix. A block placed fresh in this request is not (a cache mark on
     * it would pay a write for content that may change next request).
     * @returns {Boolean}
     * @category Placement
     */
    isSettled () {
        return this.placementCount() > 1;
    }

    /**
     * @description The block's request dict: an ephemeral user message that
     * adapters never merge with any neighbour (SvAiService.canMergeMessageDicts).
     * @param {String} roleName - the service's user role name
     * @returns {Object}
     * @category Request
     */
    messageDict (roleName) {
        return { role: roleName, content: this.text(), isEphemeral: true, isAnchoredEphemeral: true, isSettledAnchor: this.isSettled() };
    }

}.initThisClass());
