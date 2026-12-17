/**
 * @module library.view.events.gesturing.gestures.edges
 */

/**
 * @class SvEdgePanGestureRecognizer
 * @extends SvPanGestureRecognizer
 * @classdesc Subclass of SvPanGestureRecognizer that limits pan detection to gestures starting at the edge of the view.
 * Don't use this class directly - instead use its subclass for the edge you're interested in.
 *
 * Delegate messages:
 *     onEdgePanBegin
 *     onEdgePanMove
 *     onEdgePanComplete
 *     onEdgePanCancelled
 */
(class SvEdgePanGestureRecognizer extends SvPanGestureRecognizer {

    /**
     * @description Initializes the prototype slots for the class.
     * @category Initialization
     */
    initPrototypeSlots () {
        /**
         * @member {String} edgeName - The name of the edge.
         * @category Configuration
         */
        {
            const slot = this.newSlot("edgeName", null);
            slot.setSlotType("String");
        }
        /**
         * @member {Number} maxStartDistance - The maximum distance from the edge to start the gesture.
         * @category Configuration
         */
        {
            const slot = this.newSlot("maxStartDistance", 15);
            slot.setSlotType("Number");
        }
    }

    /**
     * @description Initializes the gesture recognizer.
     * @returns {SvEdgePanGestureRecognizer} The initialized instance.
     * @category Initialization
     */
    init () {
        super.init();
        this.setListenerClasses(this.defaultListenerClasses());
        this.setMinDistToBegin(5);
        this.setIsDebugging(false);
        return this;
    }

    /**
     * @description Starts the gesture recognizer.
     * @returns {SvEdgePanGestureRecognizer} The instance.
     * @category Lifecycle
     */
    start () {
        return super.start();
    }

    /**
     * @description Whether a press may become this gesture: the finger count
     * only. Whether it began near the edge needs the view's frame, and
     * measuring that on every press forced a layout per click (a click
     * changes classes just before); most presses are clicks, which never
     * move. So the edge is checked on the first move, in attemptBegin.
     * @returns {boolean}
     * @category Gesture Recognition
     */
    isReadyToBegin () {
        return this.hasOkFingerCount();
    }

    /**
     * @description Begins the gesture if the press began near the edge;
     * otherwise stops following this press.
     * @category Gesture Control
     */
    attemptBegin () {
        if (!this.didPressNearEdge()) {
            this.didFinish();
            return;
        }
        super.attemptBegin();
    }

    /**
     * @description Whether the press began within maxStartDistance of the
     * edge, measured from where it went down (not where it is now).
     * @returns {boolean}
     * @category Gesture Recognition
     */
    didPressNearEdge () {
        const downPoints = this.pointsForEvent(this.downEvent());
        return this.edgeDistancesForPoints(downPoints)[this.edgeName()] <= this.maxStartDistance();
    }

    /**
     * @description Gets the maximum edge distance.
     * @returns {number} The maximum edge distance.
     * @category Configuration
     */
    maxEdgeDistance () {
        return 100000;
    }

    /**
     * @description The distances of points from each edge of the view
     * target: for each edge, the farthest point's, so every finger must be
     * near it.
     * @param {Array<SvPoint>} points - in document coordinates
     * @returns {Object} top, bottom, left and right distances
     * @category Calculation
     */
    edgeDistancesForPoints (points) {
        const max = this.maxEdgeDistance();
        const vt = this.viewTarget();
        if (!vt) {
            this.logDebug(" missing viewTarget");
            return { top: max, bottom: max, left: max, right: max };
        }
        const f = vt.frameInDocument();
        return {
            top: points.maxValue(p => Math.abs(f.top() - p.y()), max),
            bottom: points.maxValue(p => Math.abs(f.bottom() - p.y()), max),
            left: points.maxValue(p => Math.abs(f.left() - p.x()), max),
            right: points.maxValue(p => Math.abs(f.right() - p.x()), max)
        };
    }

}.initThisClass());
