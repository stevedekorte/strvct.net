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
 * Composing a request never changes the conversation's block: placement is
 * worked out from the block a provider last accepted (the conversation's
 * anchoredEphemeralBlock, which records the model that carried it) and the
 * request's messages. The composed block rides the request
 * (SvAiRequest.anchoredEphemeralBlock, read back with inMessageDicts) and
 * becomes the conversation's only when a provider accepts that request
 * (SvAiConversation.commitAnchoredEphemeralBlock). Held in memory only: after
 * a reload there is none, and the block is simply placed fresh.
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
            const slot = this.newSlot("carrierChatModel", null); // the model a sent request carried the block to; null: none yet
            slot.setSlotType("SvAiChatModel");
            slot.setAllowsNullValue(true);
        }
        {
            const slot = this.newSlot("isSettledInRequest", false); // read from a request (inMessageDicts): it stayed where an accepted request had it
            slot.setSlotType("Boolean");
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
     * @description The anchored block in composed request dicts, rebuilt from
     * its dict (messageDict), or null when the request has none.
     * @param {Array<Object>} messages - composed request dicts, local fields intact
     * @returns {SvAnchoredEphemeralBlock|null}
     * @category Request
     */
    static inMessageDicts (messages) {
        const dict = (messages || []).find(m => m && m.isAnchoredEphemeral === true);
        if (!dict) {
            return null;
        }
        return this.clone().setText(dict.content).setAnchorMessageId(dict.anchorMessageId || null).setIsSettledInRequest(dict.isSettledAnchor === true);
    }

    /**
     * @description Whether a provider already received the block, unchanged,
     * where it is now, from this model: its bytes are in that request's cached
     * prefix. A block placed fresh is not (a cache mark on it would pay a
     * write for content that may change next request).
     * @param {SvAiChatModel} chatModel - the model the next request goes to
     * @returns {Boolean}
     * @category Placement
     */
    isCarriedBy (chatModel) {
        return this.carrierChatModel() !== null && this.carrierChatModel() === chatModel;
    }

    /**
     * @description The block's request dict: an ephemeral user message that
     * adapters never merge with any neighbour (SvAiService.canMergeMessageDicts).
     * @param {String} roleName - the service's user role name
     * @param {Boolean} isSettled - an earlier accepted request carried it here (isCarriedBy)
     * @returns {Object}
     * @category Request
     */
    messageDict (roleName, isSettled) {
        return { role: roleName, content: this.text(), isEphemeral: true, isAnchoredEphemeral: true, isSettledAnchor: isSettled, anchorMessageId: this.anchorMessageId() };
    }

}.initThisClass());
