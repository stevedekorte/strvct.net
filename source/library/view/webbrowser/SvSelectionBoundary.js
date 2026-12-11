"use strict";

/**
 * @module library.view.webbrowser
 */

/**
 * @class SvSelectionBoundary
 * @extends ProtoClass
 * @classdesc Keeps a text selection inside the element it began in. An
 * element marked data-selection-boundary (every tile, every column, the
 * breadcrumb bar) is a boundary, the innermost one counting: when
 * the selection's far end (its focus) leaves the boundary its near end (its
 * anchor) is in, the far end is pinned to that boundary's edge in the
 * direction of the drag. So a selection never spans tiles, and so never
 * columns (a drag across a column, as when sliding a tile, selected titles
 * in two columns).
 *
 * The web UI calls contain() on every selectionchange (through
 * SvDocumentListener). A selection that begins outside every boundary is
 * left alone. Pinning changes the selection, which fires selectionchange
 * again; the second call finds one boundary and returns.
 */
(class SvSelectionBoundary extends ProtoClass {

    /**
     * @description The attribute that marks a boundary.
     * @returns {String}
     * @category Boundaries
     */
    static attributeName () {
        return "data-selection-boundary";
    }

    /**
     * @description The innermost boundary holding a DOM node, or null.
     * @param {Node} aNode
     * @returns {Element|null}
     * @category Boundaries
     */
    static boundaryOf (aNode) {
        const element = (aNode && aNode.nodeType === 1) ? aNode : (aNode ? aNode.parentElement : null);
        return element ? element.closest("[" + this.attributeName() + "]") : null;
    }

    /**
     * @description Pins the selection's far end inside the boundary its near
     * end is in, if it has left it.
     * @param {Selection} selection - the document's selection
     * @returns {Boolean} whether the selection was changed
     * @category Containment
     */
    static contain (selection) {
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
            return false;
        }
        const boundary = this.boundaryOf(selection.anchorNode);
        if (!boundary || boundary.contains(selection.focusNode)) {
            return false;
        }
        const edge = document.createRange();
        edge.selectNodeContents(boundary);
        const isForward = (boundary.compareDocumentPosition(selection.focusNode) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        const end = isForward ? [edge.endContainer, edge.endOffset] : [edge.startContainer, edge.startOffset];
        selection.setBaseAndExtent(selection.anchorNode, selection.anchorOffset, end[0], end[1]);
        return true;
    }

}.initThisClass());
