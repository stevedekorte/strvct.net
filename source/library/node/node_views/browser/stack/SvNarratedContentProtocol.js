"use strict";

/**
 * @module library.node.node_views.browser.stack
 * @class SvNarratedContentProtocol
 * @extends Protocol
 * @interface
 * @classdesc Node-side contract for content whose subviews are revealed as
 * they are narrated (a conversation): whether its narration is on and heard
 * on this device. A scroll view showing such content follows it only while
 * it is (SvScrollView.followsNarration); content that does not conform is
 * followed as before.
 *
 * Data only: the node says whether it is narrated here, never how the view
 * moves. SvConversation adopts it.
 */
(class SvNarratedContentProtocol extends Protocol {

    /**
     * @description Whether this content is followed as it is narrated on this
     * device.
     * @returns {Boolean}
     * @category Scrolling
     */
    subviewsFollowNarration () {
    }

}.initThisClass());
