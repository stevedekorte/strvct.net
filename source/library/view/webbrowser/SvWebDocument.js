/**
 * @module library.view.webbrowser
 */

/**
 * @class SvWebDocument
 * @extends ProtoClass
 * @classdesc Abstraction for web document object.
 */
"use strict";

(class SvWebDocument extends ProtoClass {

    /**
     * @static
     * @description Initializes the class by setting it as a singleton.
     * @category Initialization
     */
    static initClass () {
        this.setIsSingleton(true);
    }

    /**
     * @description Initializes the prototype slots.
     * @category Initialization
     */
    initPrototypeSlots () {

        {
            //const slot = this.newSlot("cookieManager", WbCookieManager.shared());
            //slot.setSlotType("WbCookieManager");
        }
    }

    /**
     * @description Returns the shared SvDocumentBody instance.
     * @returns {SvDocumentBody} The shared SvDocumentBody instance.
     * @category Document Structure
     */
    body () {
        return SvDocumentBody.shared();
    }

    setTitle (title) {
        if (typeof document !== "undefined") {
            document.title = title;
        }
        return this;
    }

    /**
     * @description Retrieves all style sheets in the document.
     * @returns {Array<StyleSheet>} An array of StyleSheet objects.
     * @category Styling
     */
    styleSheets () {
        const sheets = [];

        // Only access document.styleSheets in browser environment
        if (typeof document !== "undefined" && document.styleSheets) {
            const elements = document.styleSheets;

            for (let i = 0; i < elements.length; i ++) {
                const sheetElement = elements[i];
                sheets.push(StyleSheet.clone().setSheetElement(sheetElement));
            }
        } else {
            console.log("styleSheets: not in browser environment - returning empty array");
        }

        return sheets;
    }

    /**
     * @description Adds a new style sheet to the document using a CSS string.
     * @param {string} cssCode - The CSS code to be added as a style sheet.
     * @returns {SvWebDocument} The current SvWebDocument instance.
     * @category Styling
     */
    addStyleSheetString (cssCode) {
        if (SvPlatform.isNodePlatform()) {
            return this;
        }

        //console.log("addStyleSheetString", cssCode);

        // Only manipulate DOM in browser environment
        if (typeof document !== "undefined" && document.createElement) {
            const styleElement = document.createElement("style");
            styleElement.innerHTML = cssCode;
            document.head.appendChild(styleElement);
        } else {
            console.log("addStyleSheetString: not in browser environment - ignoring");
        }

        return this;
    }

    /**
     * @description Installs (or replaces) the one style sheet with this id, so a
     * caller that republishes — the theme's token sheet on every navigation —
     * never accumulates stale sheets. Appended to head, so it is the LAST
     * sheet and its :root block wins ties against every earlier default.
     * @param {string} id - element id for the sheet
     * @param {string} cssCode - the CSS
     * @returns {SvWebDocument}
     * @category Styling
     */
    setStyleSheetStringForId (id, cssCode) {
        if (SvPlatform.isNodePlatform() || typeof document === "undefined") {
            return this;
        }
        const existing = document.getElementById(id);
        if (existing) {
            existing.remove();
        }
        const styleElement = document.createElement("style");
        styleElement.id = id;
        styleElement.textContent = cssCode;
        document.head.appendChild(styleElement);
        return this;
    }

    /**
     * @description Displays debug information about the document's style sheets.
     * @returns {SvWebDocument} The current SvWebDocument instance.
     * @category Debugging
     */
    show () {
        this.logDebug(":");
        this.styleSheets().forEach(sheet => sheet.show());
        return this;
    }


    isFullscreen () {
        // Document is in fullscreen mode. Also see SvWebBrowserWindow.isFullscreen().
        return !!(
            document.fullscreenElement ||
          document.webkitFullscreenElement ||
          document.mozFullScreenElement ||
          document.msFullscreenElement
        );
    }

    /**
     * @description Whether this browser can show an element full screen
     * (iPhone Safari can't, outside video).
     * @returns {Boolean}
     * @category Fullscreen
     */
    canFullscreen () {
        return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    }

    /**
     * @description Shows an element full screen, or leaves full screen if
     * anything is. Must run inside a user gesture (a tap). The browser may
     * refuse (no gesture, a permissions policy, a setting): the returned
     * promise then resolves to its reason, so the caller can say why.
     * @param {Element} element
     * @returns {Promise<String|null>} null when it went through, else why not
     * @category Fullscreen
     */
    toggleFullscreenElement (element) {
        const refused = (e) => {
            const reason = (e instanceof Error) ? e.message : String(e);
            console.warn("[SvWebDocument] full screen refused:", reason);
            return reason;
        };
        try {
            if (this.isFullscreen()) {
                const exit = document.exitFullscreen || document.webkitExitFullscreen;
                return exit ? Promise.resolve(exit.call(document)).then(() => null, refused) : Promise.resolve(null);
            }
            const request = element.requestFullscreen || element.webkitRequestFullscreen;
            if (!request) {
                return Promise.resolve("this browser has no full screen for a page");
            }
            return Promise.resolve(request.call(element)).then(() => null, refused);
        } catch (e) {
            return Promise.resolve(refused(e));
        }
    }

}).initThisClass();

SvWebDocument.shared();
