"use strict";

/**
 * @module library.node.node_views.browser.stack
 * @class SvInlineFigureSourceProtocol
 * @extends Protocol
 * @interface
 * @classdesc Node-side contract for a text node that has other nodes placed
 * inside its text (a GM's reply with a scene picture after one of its
 * sentences). SvChatMessageTile shows each placed node's own tile after its
 * sentence, where it is revealed with the text that follows it.
 *
 * Data only: the node lists what is placed where; the tile decides how it
 * looks. SvConversationMessage adopts it, asking its conversation
 * (SvConversation.inlineFiguresForMessage, none by default).
 */
(class SvInlineFigureSourceProtocol extends Protocol {

    /**
     * @description The nodes placed inside this node's text, each after the
     * sentence with index afterSentence (-1: before the first), shown there by
     * its own tile.
     * @returns {Array} [{ key, afterSentence, node }]
     * @category Inline Figures
     */
    inlineFigures () {
    }

}.initThisClass());
