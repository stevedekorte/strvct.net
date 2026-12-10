"use strict";

/**
 * @module library.node.node_views.browser.stack
 * @class SvReaderAttentionProtocol
 * @extends Protocol
 * @interface
 * @classdesc Node-side contract for what a node's tile wants from the reader
 * when it appears in a scroll view (SvScrollView_attention): whether it asks
 * the reader to act (a roll to make), and the short line that says so while
 * it is off screen. The scroll view asks only nodes that conform; any other
 * node appears without moving the view or showing a line.
 *
 * Data only: the node answers what it is, never how the view should move.
 * SvConversationMessage adopts it with defaults (nothing asked, no line);
 * a message subclass overrides the methods it needs.
 */
(class SvReaderAttentionProtocol extends Protocol {

    /**
     * @description Whether the node waits for this reader to act (a roll to
     * make, a choice to answer). While the reader follows, the view brings it
     * fully on screen when it appears.
     * @returns {Boolean}
     * @category Attention
     */
    nodeAsksForReaderAction () {
    }

    /**
     * @description A short line ("Roll requested") shown in the continue strip
     * while the tile is off screen, or null for none.
     * @returns {String|null}
     * @category Attention
     */
    nodeUnseenLabel () {
    }

}.initThisClass());
