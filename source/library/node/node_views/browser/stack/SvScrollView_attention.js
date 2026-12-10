"use strict";

/**
 * @module library.node.node_views.browser.stack
 */

/**
 * @class SvScrollView_attention
 * @extends SvScrollView
 * @classdesc What the view does when a tile appears. The node says what it is,
 * through SvReaderAttentionProtocol, never the view by its class:
 *
 * - nodeAsksForReaderAction(): it waits for this reader (a roll to make). While
 *   the reader is following, one glide brings it fully on screen, clear of the
 *   continue strip; otherwise it is left where it is and its line shows.
 * - nodeIsFollowedWhenShown(): it is followed like revealed text (another
 *   player's message): while the reader is following and the content follows
 *   narration, one glide shows it; otherwise its line shows.
 * - nodeUnseenLabel(): a short line ("Roll requested") shown in the continue
 *   strip, in the link's own style, while the tile is off screen. It clears
 *   once the tile has been on screen; a tap on it brings the tile into view.
 *
 * Tiles that appear while the view is landing on a conversation are the
 * conversation loading, and are only noted. Landing lasts until no new tile
 * has appeared for landingSettleMs(), counted from the first tile, so a slow
 * cold load, or a guest's history arriving seconds after the view opened, is
 * still loading, not news. A tile appearing after that also ends the landing pin
 * ("bottom" intent), so new content is never followed just because the reader
 * opened the conversation and has not scrolled.
 */
(class SvScrollView_attention extends SvScrollView {

    /**
     * @description How long without a new tile ends the landing.
     * @returns {Number} ms
     * @category Attention
     */
    landingSettleMs () {
        return 1500;
    }

    /**
     * @description Whether the view is still landing on its content: no tile
     * has appeared yet, or the last one appeared within landingSettleMs().
     * @returns {Boolean}
     * @category Attention
     */
    isLanding () {
        return this.landedAt() === null || performance.now() - this.landedAt() < this.landingSettleMs();
    }

    /**
     * @description Whether two nodes show the same item: the same node, or a
     * replacement (SvReaderAttentionProtocol.nodeIsSameItemAs).
     * @param {SvNode|null} a
     * @param {SvNode|null} b
     * @returns {Boolean}
     * @category Attention
     */
    isSameItem (a, b) {
        if (!a || !b) {
            return false;
        }
        return a === b || (this.seeksAttention(a) && a.nodeIsSameItemAs(b));
    }

    /**
     * @description The connected tile showing aNode, or its replacement (a
     * client's local echo replaced by the host's copy): the view's pin and
     * reading position follow it to the replacement.
     * @param {SvNode|null} aNode
     * @returns {SvDomView|null}
     * @category Attention
     */
    tileStandingFor (aNode) {
        const tile = this.tileForNode(aNode);
        if (tile || !aNode || !this.contentView()) {
            return tile;
        }
        const standIn = this.contentView().subviews().find((t) => t.element().isConnected && t.node && this.isSameItem(t.node(), aNode));
        return standIn || null;
    }

    /**
     * @description Whether the view asks a node about its arrival
     * (SvReaderAttentionProtocol).
     * @param {SvNode} node
     * @returns {Boolean}
     * @category Attention
     */
    seeksAttention (node) {
        return !!node && node.conformsToProtocol(SvReaderAttentionProtocol); // a tile's node: always an SvNode
    }

    /**
     * @description Read phase: the tiles whose nodes appeared since the last
     * pass, with their positions. Ends the landing pin when one arrives.
     * @param {Object} geometry - scrollGeometry() snapshot.
     * @returns {Array} [{ tile, node, top, height }]
     * @category Attention
     */
    noticeArrivals (geometry) {
        const contentView = this.contentView();
        if (!contentView) {
            return [];
        }
        const noticed = this.noticedNodes();
        const landing = this.isLanding();
        const arrivals = [];
        contentView.subviews().forEach((tile) => {
            const node = tile.node ? tile.node() : null;
            if (node && !noticed.has(node) && tile.element().isConnected) {
                noticed.add(node);
                if (landing) {
                    this.setLandedAt(performance.now()); // still loading: landing lasts until tiles stop appearing
                }
                if (!landing || this.isSameItem(node, this.pendingAnchorNode())) {
                    arrivals.push({ tile, node, top: tile.element().offsetTop, height: tile.element().offsetHeight });
                }
            }
        });
        if (arrivals.length && this.scrollIntent() === "bottom") {
            // the landing pin held the view at the end: the reading position is
            // the end, wherever the last write left scrollTop
            this.setScrollIntent("preserve");
            this.deriveViewportRef(Object.assign({}, geometry, { scrollTop: Math.max(0, geometry.naturalHeight - geometry.clientHeight) }));
        }
        return arrivals;
    }

    /**
     * @description Write phase: acts on each arrival.
     * @param {Array} arrivals - noticeArrivals().
     * @param {Object} geometry - the geometry after this pass's writes.
     * @returns {SvScrollView}
     * @category Attention
     */
    actOnArrivals (arrivals, geometry) {
        const pending = this.pendingAnchorNode();
        const sent = pending ? arrivals.find((a) => this.isSameItem(a.node, pending)) : null;
        if (sent) {
            // the reader's own message, shown at last: it is their send
            this.anchorOnSubview(sent.tile);
            return this;
        }
        arrivals.forEach((a) => this.actOnArrival(a, geometry));
        return this;
    }

    /**
     * @description One arrival: brought into view if it asks for the reader and
     * the reader is following; else noted as unseen if it has a line and is
     * not on screen.
     * @param {Object} a - { tile, node, top, height }
     * @param {Object} geometry
     * @returns {SvScrollView}
     * @category Attention
     */
    actOnArrival (a, geometry) {
        SvScrollTrace.shared().record("arrive", { node: a.node.svType(), top: a.top, h: a.height, top0: Math.round(geometry.scrollTop) });
        const attentive = this.seeksAttention(a.node);
        const asks = attentive && a.node.nodeAsksForReaderAction();
        const followed = attentive && a.node.nodeIsFollowedWhenShown();
        if ((asks || followed) && this.isFollowing() && !this.isInUserScrollSession() && this.bringsArrivalsIntoView()) {
            this.bringIntoView(a, geometry);
        } else if (this.labelForNode(a.node) && this.clearFractionFor(a.top, a.height, geometry) < 0.99) {
            this.addUnseenNode(a.node);
        }
        return this;
    }

    /**
     * @description Whether arrivals that ask for the reader are glided to (a
     * hook: false where nothing should move the view by itself).
     * @returns {Boolean}
     * @category Attention
     */
    bringsArrivalsIntoView () {
        return this.followsNarration();
    }

    /**
     * @description One glide that shows the whole arrival above the continue
     * strip, its top staying on screen, never past the natural end.
     * @param {Object} a - { top, height }
     * @param {Object} geometry
     * @returns {SvScrollView}
     * @category Attention
     */
    bringIntoView (a, geometry) {
        const target = Math.min(a.top + a.height + this.stripClearancePx() - geometry.clientHeight,
            a.top - this.followMarginPx(), geometry.naturalHeight - geometry.clientHeight);
        if (target > geometry.scrollTop + 0.5) {
            this.glideTo(target, this.attentionGlideMs(), geometry.scrollTop);
        }
        return this;
    }

    /**
     * @description How long the glide to an arrival takes.
     * @returns {Number} ms
     * @category Attention
     */
    attentionGlideMs () {
        return 600;
    }

    /**
     * @description Room kept under what is brought into view: the continue
     * strip's height, so nothing is left under it.
     * @returns {Number} px
     * @category Attention
     */
    stripClearancePx () {
        return this.scrollToBottomButton() ? this.scrollToBottomButton().stripHeightPx() : 0;
    }

    /**
     * @description The share of a box that is on screen and clear of the strip
     * when it shows.
     * @param {Number} top
     * @param {Number} height
     * @param {Object} geometry
     * @returns {Number} 0..1
     * @category Attention
     */
    clearFractionFor (top, height, geometry) {
        const button = this.scrollToBottomButton();
        const cover = button && button.isButtonVisible() ? this.stripClearancePx() : 0;
        const visible = Math.min(top + height, geometry.scrollTop + geometry.clientHeight - cover) - Math.max(top, geometry.scrollTop);
        return height > 0 ? Math.max(0, Math.min(1, visible / Math.min(height, geometry.clientHeight - cover))) : 0;
    }

    // --- unseen lines ---

    /**
     * @description A placed element (a picture inside a reply) is on show:
     * the first time its key is seen, it is revealed (revealPlacedElement),
     * unless the view is still landing (loading, not news). Later showings of
     * the same key (a rebuilt tile, a rewritten value) are not news either.
     * @param {Element} element
     * @param {String} key
     * @param {String} label - e.g. "Picture"
     * @returns {SvScrollView}
     * @category Attention
     */
    notePlacedElementShown (element, key, label) {
        const shown = this.shownPlacedKeys();
        if (shown.has(key)) {
            return this;
        }
        shown.add(key);
        if (!this.isLanding()) {
            this.revealPlacedElement(element, label);
        }
        return this;
    }

    /**
     * @description Something placed inside a tile (a picture in a reply) has
     * just been shown: followed like revealed text while the reader follows
     * the narration; otherwise, if it is off screen, noted as unseen with its
     * line.
     * @param {Element} element
     * @param {String} label - e.g. "Picture"
     * @returns {SvScrollView}
     * @category Attention
     */
    revealPlacedElement (element, label) {
        if (this.isFollowing() && this.followsNarration()) {
            this.keepElementInView(element);
        } else {
            this.addUnseenNode({ element, label, isPlacedElement: true });
        }
        return this;
    }

    /**
     * @description A placed element's top and height in content coordinates.
     * @param {Element} element
     * @param {Object} geometry
     * @returns {Object} { top, height }
     * @category Attention
     */
    placedElementBox (element, geometry) {
        const r = element.getBoundingClientRect();
        const v = this.element().getBoundingClientRect();
        return { top: r.top - v.top + geometry.scrollTop, height: r.height };
    }

    /**
     * @description The node's line, or null.
     * @param {SvNode} node
     * @returns {String|null}
     * @category Attention
     */
    labelForNode (node) {
        if (node.isPlacedElement) { // an entry revealPlacedElement made, not a node
            return node.label;
        }
        const label = this.seeksAttention(node) ? node.nodeUnseenLabel() : null;
        return label || null;
    }

    /**
     * @description Notes a node as unseen (once).
     * @param {SvNode} node
     * @returns {SvScrollView}
     * @category Attention
     */
    addUnseenNode (node) {
        if (!this.unseenNodes().includes(node)) {
            this.unseenNodes().push(node);
        }
        return this;
    }

    /**
     * @description Drops unseen nodes whose tiles are gone or have been on
     * screen (60% of them, or of the screen if taller, clear of the strip).
     * Reads only the unseen tiles' positions; writes nothing.
     * @param {Object} geometry
     * @returns {SvScrollView}
     * @category Attention
     */
    pruneUnseenForGeometry (geometry) {
        const unseen = this.unseenNodes();
        if (unseen.length === 0) {
            return this;
        }
        this.setUnseenNodes(unseen.filter((node) => {
            if (node.isPlacedElement) {
                if (!node.element.isConnected) {
                    return false;
                }
                const box = this.placedElementBox(node.element, geometry);
                return this.clearFractionFor(box.top, box.height, geometry) < 0.6;
            }
            const tile = this.tileForNode(node);
            if (!tile) {
                return false;
            }
            const e = tile.element();
            return this.clearFractionFor(e.offsetTop, e.offsetHeight, geometry) < 0.6;
        }));
        return this;
    }

    /**
     * @description The line to show for what is unseen, or null: each distinct
     * label once, in order of appearance.
     * @returns {String|null}
     * @category Attention
     */
    unseenLabel () {
        const labels = [];
        this.unseenNodes().forEach((node) => {
            const label = this.labelForNode(node);
            if (label && !labels.includes(label)) {
                labels.push(label);
            }
        });
        return labels.length ? labels.join(" · ") : null;
    }

    /**
     * @description Where an unseen entry is, in content coordinates: a node's
     * tile, or an element placed inside one; null if its tile is gone.
     * @param {SvNode|Object} entry - a node, or { element, label, isPlacedElement }
     * @param {Object} geometry
     * @returns {Object|null} { top, height }
     * @category Attention
     */
    unseenEntryBox (entry, geometry) {
        if (entry.isPlacedElement) {
            return this.placedElementBox(entry.element, geometry);
        }
        const tile = this.tileForNode(entry);
        return tile ? { top: tile.element().offsetTop, height: tile.element().offsetHeight } : null;
    }

    /**
     * @description A tap on the line: one glide to the first unseen tile. A
     * deliberate move by the reader, so they stay a reader.
     * @returns {SvScrollView}
     * @category Attention
     */
    revealFirstUnseen () {
        const entry = this.unseenNodes()[0];
        const g = entry ? this.scrollGeometry() : null;
        const box = entry ? this.unseenEntryBox(entry, g) : null;
        if (!box) {
            return this;
        }
        const target = Math.min(box.top - this.followMarginPx(),
            box.top + box.height - (g.clientHeight - this.stripClearancePx()));
        this.setIsFollowing(false);
        this.glideTo(Math.max(0, Math.min(target, g.scrollHeight - g.clientHeight)), this.linkGlideMs(), g.scrollTop);
        return this;
    }

}.initThisCategory());
