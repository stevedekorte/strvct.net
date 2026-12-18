"use strict";

/**
 * @class SvPlatform
 * @extends Object
 * @classdesc Handles platform detection and environment setup for both browser and Node.js environments.
 * Provides unified interface for environment-specific operations and polyfills.
 */


/*
console.log("console.log test");
console.error("console.error test");
console.warn("console.warn test");
console.info("console.info test");
console.debug("console.debug test");
*/

// SvPlatform.getWindowLocationURL().explicitOrigin()

URL.prototype.explicitOrigin = function () {
    const scheme = this.protocol.slice(0, -1);            // drop trailing “:”
    const host   = this.hostname;
    const port   = this.port || (
        scheme === "https" ? "443" :
            scheme === "http"  ? "80"  :
                ""
    );
    return `${scheme}://${host}${port ? ":" + port : ""}`;
};

class SvPlatform extends Object {

    static _isNodePlatform = null;

    /**
   * @static
   * @description Detects if running in Node.js platform
   * @returns {boolean} True if running in Node.js
   * @category Environment Detection
   */
    static isNodePlatform () {
        if (this._isNodePlatform === null) {
            // we'll assume no polyfills at this point, so this should be a valid test
            this._isNodePlatform = (typeof process !== "undefined" &&
                  process.versions &&
                  process.versions.node);
        }
        return this._isNodePlatform;
    }

    /**
   * @static
   * @description Detects if running in browser platform
   * @returns {boolean} True if running in browser
   * @category Environment Detection
   */
    static isBrowserPlatform () {
        return !this.isNodePlatform();
        /*
      // we might have polyfills
      return (typeof window !== 'undefined' &&
              typeof document !== 'undefined');
      */
    }

    /**
   * @static
   * @description Whether there is a real browser window to measure and
   * scroll: not Node (whose shims give a document object but no window
   * size, as on a headless host).
   * @returns {boolean}
   * @category Environment Detection
   */
    static hasBrowserWindow () {
        return this.isBrowserPlatform() && typeof document !== "undefined" && typeof globalThis.innerWidth === "number";
    }

    /**
   * @static
   * @private
   * @type {boolean}
   * @description Flag to track if environment has been set up
   */
    static _didSetupEnvironment = false;

    static _promiseReady = null;

    static async asyncSetup () {
        if (this.isNodePlatform()) {
            await this.asyncSetupForNode();
        } else {
            await this.asyncSetupForBrowser();
        }
    }

    static async asyncSetupForBrowser () {
        // console.log("SvPlatform asyncSetupForBrowser");
    }

    static async asyncSetupForNode () {
        //console.log("SvPlatform asyncSetupForNode");
        this.setupPerformance();
        this.setupNodeTLS();
        // DISABLED: We use our own LevelDB implementation
        // await this.asyncSetupNodeIndexedDB();
    }

    /**
   * @static
   * @description Sets up TLS configuration for Node.js development environment
   * @category Node.js Setup
   */
    static setupNodeTLS () {
        // Allow self-signed certificates (a local dev HTTPS proxy) only when
        // asked: turning verification off process-wide is unsafe for a Node
        // process that talks to real services (a headless session host).
        if (process.env.SV_ALLOW_SELF_SIGNED_TLS === "1") {
            process.env["NODE_TLS_REJECT_UNAUTHORIZED"] = 0;
        }
    }

    // DISABLED: We use our own LevelDB implementation via SvIndexedDbFolder
    // The node-indexeddb-lmdb polyfill is not needed and can conflict

    static setupPerformance () {
        // Setup basic performance API if not available
        if (!SvGlobals.has("performance")) {
            SvGlobals.set("performance", {
                now: () => Date.now(),
                timing: {
                    navigationStart: Date.now()
                }
            });
        }
    }

    static getWindowLocationURL () {
        if (SvPlatform.isNodePlatform()) {
            return new URL("file://" + this.getWorkingDirectory() + "/index.js");
        }
        return new URL(window.location.href);
    }

    // --- environment info ---
    // Models read the page they run in through these, never through
    // window / navigator / document, so they stay headless-clean.

    /**
     * @static
     * @description The URL of the page the app runs in (origin, host, port, query).
     * @returns {URL|null} null headless, where there is no page
     * @category Environment Info
     */
    static pageUrl () {
        return this.isBrowserPlatform() ? new URL(window.location.href) : null;
    }

    /**
     * @static
     * @returns {String|null} the browser's user agent string; null headless
     * @category Environment Info
     */
    static userAgent () {
        return this.isBrowserPlatform() ? navigator.userAgent : null;
    }

    /**
     * @static
     * @returns {String|null} the page that linked to this one, if any; null headless
     * @category Environment Info
     */
    static referrer () {
        return this.isBrowserPlatform() ? (document.referrer || null) : null;
    }

    // --- ready ---

    static async promiseReady () {
        if (this._promiseReady === null) {
            if (SvPlatform.isNodePlatform()) {
                this._promiseReady = this.promiseReadyOnNode();
            } else {
                this._promiseReady = this.promiseReadyInBrowser();
            }
        }
        return this._promiseReady;
    }

    static async promiseReadyOnNode () {
    //console.log("promiseReadyOnNode: starting SvBootLoader on Node");
    // In Node.js, we can start immediately since the process is already ready
    // Wait for next tick to ensure all modules are loaded
        await new Promise(resolve => {
            process.nextTick(() => {
                resolve();
            });
        });
    }

    static async promiseReadyInBrowser () {
        // Boot needs the parsed DOM (document.body for the loading view), not
        // the window "load" event — waiting for "load" serialized boot behind
        // every stylesheet, font, and synchronous script on the host page.
        // readyState is "interactive" once parsing completes, which is when
        // the (deferred) boot module scripts run — so this usually resolves
        // immediately.
        await new Promise(resolve => {
            if (document.readyState !== "loading") {
                resolve();
            } else {
                document.addEventListener("DOMContentLoaded", () => {
                    resolve();
                }, { once: true });
            }
        });
    }

    static async asyncWaitForNextRender () {
        if (SvPlatform.isNodePlatform()) {
            return;
        }
        // Double rAF resolves after the next paint — but rAF never fires
        // when the page can't paint: headless browsers, and hidden /
        // backgrounded tabs (Chrome suspends rAF entirely while
        // document.hidden). App boot awaits this, so without a fallback
        // the app hangs forever when opened in a background tab. Race a
        // timeout: painting pages resolve via rAF within ~2 frames; the
        // timeout only wins when no paint is coming.
        return new Promise(resolve => {
            let done = false;
            const finish = () => {
                if (!done) {
                    done = true;
                    resolve();
                }
            };
            requestAnimationFrame(() => {
                requestAnimationFrame(finish); // Resolves after the paint
            });
            setTimeout(finish, document.hidden ? 50 : 500);
        });
    }

    static isOnline () {
        if (this.isBrowserPlatform()) {
            return navigator.onLine;
        }
        // assume online for non-browser platforms?
        return true;
    }
}

SvGlobals.set("SvPlatform", SvPlatform);
//await SvPlatform.asyncSetup();

