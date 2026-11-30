/**
 * @module library.services.AiServiceKit
 */

"use strict";

/**
 * @class SvXhrRequest
 * @extends SvStorableNode
 * @classdesc Wrapper for request to API service that manages streaming the response and checking for various errors.
 *
 * Caller can set:
 *   - delegate
 *   - url (required)
 *   - headers
 *   - body
 *   - json
 *   - isStreaming (default false)
 *   - requestId (default puuid)
 *   - retryDelaySeconds
 *   - maxRetries (default 0 - automatic retry is opt-in, see the slot comment)
 *
 * Delegate protocol:
 *
 *   onRequestBegin(request)
 *   onRequestProgress(request)
 *
 *   onRequestSuccess(request)
 *   onRequestFailure(request)
 *   onRequestAbort(request)
 *   onRequestError(request, error)
 *
 *   onRequestComplete(request) // send whether success, error, or aborted
 *
 * Delegate can get info via:
 *
 *   request.fullContent()
 *   request.status()
 *   request.error()
 *
 */

(class SvXhrRequest extends SvStorableNode {

    initPrototypeSlots () {
    /**
     * @member {Object} delegate - Optional reference to object that owns request
     */
        {
            const slot = this.newSlot("delegate", null);
            slot.setSlotType("Object");
            slot.setShouldStoreSlot(true);
        }

        /**
     * @member {String} url - The URL string for the request.
     */
        {
            const slot = this.newSlot("url", null);
            slot.setLabel("URL");
            slot.setIsSubnodeField(true);
            slot.setCanInspect(true);
            slot.setSlotType("String");
            slot.setShouldStoreSlot(true);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {Object} requestOptions - dictionary containing method, headers, body
     */
        {
            const slot = this.newSlot("requestOptions", null);
            slot.setInspectorPath("Parameters");
            slot.setSlotType("Object");
            slot.setShouldStoreSlot(true);
        }

        /**
     * @member {XMLHttpRequest} xhr - The XMLHttpRequest object.
     */
        {
            const slot = this.newSlot("xhr", null);
            slot.setSlotType("XMLHttpRequest");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Promise} xhrPromise - The promise for the XMLHttpRequest.
     */
        {
            const slot = this.newSlot("xhrPromise", null);
            slot.setSlotType("Promise");
        }

        // --- Settings ---

        /**
     * @member {String} responseType - The XMLHttpRequest responseType ('', 'arraybuffer', 'blob', 'document', 'json', 'text')
     */
        {
            const slot = this.newSlot("responseType", "");
            slot.setLabel("Response Type");
            slot.setInspectorPath("Settings");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(true);
            slot.setDescription("The XMLHttpRequest responseType. Use 'blob' for binary data like images or audio.");
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {Number} retryDelaySeconds - The delay before retrying the request.
     */
        {
            const slot = this.newSlot("retryDelaySeconds", 1);
            slot.setLabel("Retry Delay Seconds");
            slot.setInspectorPath("Settings");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }


        {
            const slot = this.newSlot("timeoutPeriodInMs", 60 * 1000);
            slot.setLabel("Timeout Period Ms");
            slot.setInspectorPath("Settings");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {Number} stallTimeoutPeriodInMs - For a streamed response: once
     * bytes are arriving, fail only after this long with NO new bytes, rather
     * than after a total period (a long reply still streaming is healthy).
     * Before the first byte, timeoutPeriodInMs still applies. Null (default)
     * keeps the plain total timeout.
     */
        {
            const slot = this.newSlot("stallTimeoutPeriodInMs", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Number} sentAt - Date.now() when the attempt was sent: a
     * timeout says how long it really waited, not only the period set.
     */
        {
            const slot = this.newSlot("sentAt", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Number} lastProgressTime - Date.now() of the attempt's start or
     * its latest received bytes; read by the stall watch.
     */
        {
            const slot = this.newSlot("lastProgressTime", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Boolean} didReceiveBytes - This attempt received response bytes.
     * Tracked, not read back from the XHR: a timeout or abort empties
     * responseText, which made a reply cut off mid-stream look unanswered.
     */
        {
            const slot = this.newSlot("didReceiveBytes", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Boolean} isAbortingStalledAttempt - True only inside onStall's
     * abort, so onXhrAbort can tell it from a caller's abort.
     */
        {
            const slot = this.newSlot("isAbortingStalledAttempt", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        // Automatic retry is OPT-IN: 0 means "never retry automatically", and
        // setMaxRetries(n) turns it on for a request the caller knows is safe to
        // repeat. Blanket retry is not safe here:
        //   - SvAiRequest composes an SvXhrRequest and consumes it incrementally,
        //     so a silent restart would re-deliver the prefix it already read.
        //   - A non-idempotent POST (an image job submit) can be re-charged: our
        //     proxy reports a 502 for a socket error that may fire AFTER the
        //     upstream accepted the request and created a billable job.
        // Changing the default from 3 to 0 takes NOTHING away, because the 3
        // was inert: maxRetries was read in exactly one place
        // (hasExceededMaxRetries), which was called in exactly one place
        // (retryIfApplicable), which had no callers at all. No request has ever
        // retried automatically. 0 is therefore the value that PRESERVES the
        // old behavior; leaving it at 3 would have silently switched on three
        // automatic retries for every XHR in the framework, streaming AI
        // requests included.
        //
        // The manual "Retry Request" inspector action is a separate path and is
        // unaffected: retryRequest() has never consulted maxRetries.
        //
        // This slot is not stored (setShouldStoreSlot(false) below), so changing
        // the default does not reach any record already on disk or in the cloud.
        {
            const slot = this.newSlot("maxRetries", 0);
            slot.setLabel("Max Retries");
            slot.setInspectorPath("Settings");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        // One narrow retry that IS safe for a streaming consumer: a failure that
        // left no response at all (status 0, not one byte received, not an
        // abort) — a network blip before the server answered. Nothing was read,
        // so nothing can be re-delivered. Opt-in (SvAiRequest turns it on);
        // independent of maxRetries. A stream that fails after any byte arrived
        // is never retried here.
        {
            const slot = this.newSlot("retriesUnansweredFailureOnce", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        // True only while the asyncSend() loop is waiting out the backoff delay
        // between attempts. There is no live XHR to cancel in that window, so
        // abort() consults this to stop the loop instead of doing nothing.
        {
            const slot = this.newSlot("isWaitingToRetry", false);
            slot.setLabel("Is Waiting To Retry");
            slot.setInspectorPath("State");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        // retry count
        {
            const slot = this.newSlot("retryCount", 0);
            slot.setLabel("Retry Count");
            slot.setInspectorPath("State");
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        // --- State ---


        /**
     * @member {String} status - The status of the request.
     */
        {
            const slot = this.newSlot("status", "");
            slot.setLabel("Status");
            slot.setInspectorPath("State");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {String} requestId - The request ID. A UUID set on init.
     */
        {
            const slot = this.newSlot("requestId", null);
            slot.setLabel("Request ID");
            slot.setInspectorPath("State");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {Error} error - The error object.
     */
        {
            const slot = this.newSlot("error", null);
            slot.setLabel("Error");
            slot.setInspectorPath("State");
            slot.setSlotType("Error");
            slot.setSummaryFormat("{key}:\n{value}");
        }

        {
            const slot = this.newSlot("errorString", "");
            slot.setLabel("Error String");
            slot.setInspectorPath("State");
            slot.setCanEditInspection(false);
            slot.setIsSubnodeField(true);
            slot.setSlotType("String");
            slot.setSummaryFormat("{key}:\n{value}");
        }


        /**
     * @member {Boolean} didAbort - Whether the request was aborted.
     */
        {
            const slot = this.newSlot("didAbort", false);
            slot.setLabel("Aborted");
            slot.setInspectorPath("State");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {Boolean} didTimeout - Whether the request timed out.
     */
        {
            const slot = this.newSlot("didTimeout", false);
            slot.setLabel("Timed Out");
            slot.setInspectorPath("State");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setSummaryFormat("{key}:\n{value}");
        }

        /**
     * @member {Array} expectedErrorStatusCodes - HTTP status codes which are a
     * normal outcome for this request rather than a failure — e.g. [404] for a
     * request that asks "does this resource exist?" and reads absence as an
     * answer. Such a response is not logged as an error. Error state itself is
     * unchanged (hasError() still reports it), so callers branch on status().
     */
        {
            const slot = this.newSlot("expectedErrorStatusCodes", null);
            slot.setSlotType("Array");
            slot.setAllowsNullValue(true);
        }

        /**
     * @member {Action} retryRequestAction - The action to retry the request.
     */
        {
            const slot = this.newSlot("retryRequestAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Retry Request");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setIsSubnodeField(true);
            slot.setActionMethodName("retryRequest");
        }

        /**
     * @member {Action} copyBodyAction - The action to copy the request body.
     */
        {
            const slot = this.newSlot("copyBodyAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Copy Body");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setIsSubnodeField(true);
            slot.setActionMethodName("copyBody");
        }

        /**
     * @member {Action} copyResponseTextAction - The action to copy the response text.
     */
        {
            const slot = this.newSlot("copyResponseTextAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Copy Response Text");
            slot.setSyncsToView(false);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setIsSubnodeField(true);
            slot.setActionMethodName("copyResponseText");
        }


        /**
     * @member {Promise} completionPromise - Promise that resolves when the XHR request completes (success, error, or abort)
     */
        {
            const slot = this.newSlot("completionPromise", null);
            slot.setSlotType("Promise");
            slot.setShouldStoreSlot(false);
            slot.setDescription("Promise that resolves when the XHR request completes, regardless of outcome");
        }

        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
    }


    /**
   * Initializes the SvAiRequest instance
   */
    init () {
        super.init();
        this.setIsDebugging(false);
        this.setRequestId(this.puuid());
        this.setRequestOptions({});
        this.setCompletionPromise(Promise.clone());
    }


    finalInit () {
        super.finalInit();
        this.setTitle("XHR Request");
    }

    logPrefix () {
        return "[" + this.svTypeId() + ":" + this.requestId() + "]";
    }

    /**
     * @description Describes an XHR event handler for performance reports.
     * Without it a slow one reports only as
     * {"durationMs":2959,"event":"XMLHttpRequestProgressEvent"} — which
     * request, and which phase, is unrecoverable. Lazy: only called when a
     * report actually fires, so the url work is off the hot path.
     * @param {string} handlerName - e.g. "onXhrProgress"
     * @returns {string} e.g. "SvXhrRequest.onXhrProgress(/v1/chat/completions)"
     * @category Performance Reporting
     */
    descriptionForXhrEvent (handlerName) {
        let path = this.url() || "";
        try {
            path = new URL(path).pathname;
        } catch {
            // non-absolute or malformed url — keep it as-is
        }
        return this.svTypeId() + "." + handlerName + "(" + path + ")";
    }

    // --- request options helpers ---

    /*
    example request options:

    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Authorization": `Bearer ${apiKey}`,
        'Accept-Encoding': 'identity'
      },
      body: this.body()
    }
  */

    errorString () {
        return this.error() ? this.error().message : "";
    }

    /**
   * Sets the method for the request
   * @param {string} method
   * @returns {SvXhrRequest}
   */
    setMethod (method) {
        assert(Type.isString(method));
        this.requestOptions().method = method;
        return this;
    }

    method () {
        return this.requestOptions().method;
    }

    /**
   * Sets the headers for the request
   * @param {Object} headers
   * @returns {SvXhrRequest}
   */
    setHeaders (headers) {
        assert(Type.isDictionary(headers) && Type.isDeepJsonType(headers));
        this.requestOptions().headers = headers; // replace them entirelly
        return this;
    }

    headers () {
        return this.requestOptions().headers;
    }

    /**
   * Sets the body for the request
   * @param {string|FormData|Blob|ArrayBuffer} body
   * @returns {SvXhrRequest}
   */
    setBody (body) {
        assert(Type.isString(body) || Type.isFormData(body) || Type.isBlob(body) || Type.isArrayBuffer(body));
        this.requestOptions().body = body;
        return this;
    }

    body () {
        return this.requestOptions().body;
    }

    /**
   * Returns the number of bytes in the response
   * @returns {number}
   */
    contentByteCount () {
        const xhr = this.xhr();
        if (!xhr) {
            return 0;
        }

        // Handle different response types
        if (this.responseType() === "blob" && xhr.response) {
            return xhr.response.size || 0;
        } else if (this.responseType() === "arraybuffer" && xhr.response) {
            return xhr.response.byteLength || 0;
        } else if ((this.responseType() === "" || this.responseType() === "text") && xhr.responseText) {
            return xhr.responseText.length;
        }

        return 0;
    }

    /**
   * @description The response body as a Blob, for a "blob" response type. A
   * headless XHR (Node's xhr2) does not make Blobs and answers with the
   * bytes; they are wrapped here, so callers read a Blob either way.
   * @returns {Blob|null}
   * @category Response
   */
    responseBlob () {
        const response = this.xhr() ? this.xhr().response : null;
        if (!response || response instanceof Blob) {
            return response || null;
        }
        return new Blob([response]);
    }

    /**
   * Returns the subtitle for the request
   * @returns {string}
   */
    subtitle () {
        return [this.contentByteCount() + " bytes received", this.status()].join("\n");
    }

    /**
   * Displays the request details
   */
    showRequest () {
        if (this.isDebugging()) console.log(this.logPrefix(), this.description());
    }

    /**
   * Displays the response details
   */
    showResponse () {
        throw new Error("showResponse not implemented");
    }

    /**
   * Returns a description of the response size
   * @returns {string}
   */
    responseSizeDescription () {
        const size = this.contentByteCount();
        return SvByteFormatter.clone().setValue(size).formattedValue();
    }

    /**
   * Returns the curl command for the request
   * @returns {string}
   */
    curlCommand () {
        const parts = [
            "curl  --insecure \"" + this.url() + '"',
        ];
        const headers = this.requestOptions().headers;

        Object.keys(headers).forEach((k) => {
            const v = headers[k];
            parts.push(` --header "${k}: ${v}"`);
        });

        const data = this.body();
        parts.push(" --data '" + data + "'");
        return parts.join(" \\\n");
    }

    /**
   * Returns a description of the request
   * @returns {string}
   */
    descriptionJson () {
        const optionsCopy = JSON.parse(JSON.stringify(this.requestOptions())); // breaks for non-JSON!

        let bodyInfo = "";
        const isFormData = Type.isFormData(optionsCopy.body);

        if (isFormData) {
            bodyInfo = "FormData (multipart/form-data, Content-Type set automatically by browser with boundary)";
        } else if (Type.isString(optionsCopy.body)) {
            const preview = optionsCopy.body.substring(0, 200) + (optionsCopy.body.length > 200 ? "..." : "");
            bodyInfo = `String: ${preview}`;
        } else if (Type.isBlob(optionsCopy.body)) {
            bodyInfo = `Blob, size: ${optionsCopy.body.size} bytes, type: ${optionsCopy.body.type || "unknown"}`;
        } else if (Type.isArrayBuffer(optionsCopy.body)) {
            bodyInfo = `ArrayBuffer, size: ${optionsCopy.body.byteLength} bytes`;
        }

        const maxBodyLength = 1000;
        if (optionsCopy.body && typeof optionsCopy.body === "string" && optionsCopy.body.length > maxBodyLength) {
            optionsCopy.body = optionsCopy.body.substring(0, maxBodyLength) + "...";
        }

        // let's also clip the authorization header to just the first 10 characters
        if (optionsCopy.headers && optionsCopy.headers.Authorization) {
            optionsCopy.headers.Authorization = optionsCopy.headers.Authorization.substring(0, 20) + "...";
        }

        delete optionsCopy["body"]; // show bodyInfo instead
        optionsCopy.bodyInfo = bodyInfo;
        const json = {
            requestId: this.requestId(),
            url: this.url(),
            method: this.method(),
            options: optionsCopy,
            readableState: this.readableJsonState()
        };

        return json;
    }

    description () {
        return JSON.stringify(this.descriptionJson(), null, 2);
    }

    clear () {
        assert(!this.isActive(), "attempting to clear an active request");
        // clear such that we can reuse the request
        this.setError(null);
        this.setXhr(null);
        this.setXhrPromise(Promise.clone());
        this.setCompletionPromise(Promise.clone());
        this.setStatus("");
        this.setDidAbort(false);
        this.setDidTimeout(false);
        this.setRetryCount(0);
    }

    assertValid () {
        assert(this.url(), "url is required");

        const options = this.requestOptions();
        assert(options.method, "method is required");
        assert(options, "requestOptions is required");
        assert(options.headers, "headers is required");
        assert(Type.isDictionary(options.headers), "headers must be a dictionary");
        const body = options.body;
        // Body is optional for GET/HEAD requests
        if (body !== undefined && body !== null) {
            assert(Type.isString(body) || Type.isFormData(body) || Type.isBlob(body) || Type.isArrayBuffer(body), "body must be a string, FormData, Blob, or ArrayBuffer");
        }
    }

    /**
   * Sends the request and streams the response
   * @returns {Promise}
   */


    async asyncSend () { // does not throw errors - sets error if there is one. Caller must check hasError() and error()
        if (typeof SvTransactionContext !== "undefined") {
            SvTransactionContext.noteEffect("sending a request"); // Client Transactions: a rollback cannot unsend it
        }
        this.setCompletionPromise(Promise.clone());

        while (true) {
            await this.asyncSendOneAttempt();
            if (!this.shouldRetryAfterAttempt()) {
                break;
            }
            await this.asyncWaitForRetryDelay();
            if (this.didAbort()) {
                throw new Error("aborted"); // same rejection a mid-flight abort gives
            }
            this.prepareForRetryAttempt();
        }

        this.finishAfterFinalAttempt();
    }

    /**
   * @category XHR
   * @description Performs one attempt: builds the XHR, sends it, and waits for it
   * to settle. The outcome is left on the request (error / status) for
   * shouldRetryAfterAttempt() and finishAfterFinalAttempt() to classify.
   * Rejects only when the request was aborted, which is how this class has always
   * reported an abort to its caller.
   * @returns {Promise}
   */
    async asyncSendOneAttempt () {
        this.setXhrPromise(Promise.clone());

        this.setError(null); // clear error (in case we are retrying)
        this.setDidReceiveBytes(false);
        assert(!this.xhr());

        this.assertValid();

        //console.log(this.logPrefix(), "--- URL ---\n", this.activeApiUrl(), "\n-----------");
        //console.log(this.logPrefix(), "--- CURL ---\n", this.curlCommand(), "\n-----------");

        this.setStatus("sending request...");

        const xhr = new XMLHttpRequest();
        this.setXhr(xhr);
        xhr.timeout = this.xhrTimeoutPeriodInMs();
        xhr.open(this.method(), this.url());


        // set headers
        const options = this.requestOptions();

        // Special handling for FormData - never set Content-Type manually
        const isFormData = Type.isFormData(options.body);

        for (const header in options.headers) {
            const value = options.headers[header];

            // Skip Content-Type header for FormData - browser must set it with boundary
            if (isFormData && header.toLowerCase() === "content-type") {
                console.warn("**WARNING**:", this.logPrefix(), "Skipping Content-Type header for FormData - browser will set it with boundary");
                continue;
            }
            if (header.toLowerCase() === "accept-encoding") {
                console.warn("**WARNING**:", this.logPrefix(), "Skipping Accept-Encoding header - browser will set it automatically");
            } else {
                xhr.setRequestHeader(header, value);
            }
        }

        if (this.isDebugging()) {
            console.log(this.logPrefix(), "Sending request:", this.description());
        }

        xhr.responseType = this.responseType(); // "" or "text" is required for streams, "blob" or "arraybuffer" for binary data

        const em = SvEventManager.shared();

        // NOTE: This is the reason why we use the false argument for the third argument to addEventListener:
        // https://stackoverflow.com/questions/51204603/read-response-stream-via-xmlhttprequest

        xhr.addEventListener("loadstart", (event) => {
            em.safeWrapEvent(() => {
                this.onXhrLoadStart(event);
            }, event, () => this.descriptionForXhrEvent("onXhrLoadStart"));
        });

        xhr.addEventListener("progress", (event) => {
            em.safeWrapEvent(() => {
                this.onXhrProgress(event);
            }, event, () => this.descriptionForXhrEvent("onXhrProgress"));
        }, false);

        xhr.addEventListener("load", (event) => {
            em.safeWrapEvent(() => {
                this.onXhrLoad(event);
            }, event, () => this.descriptionForXhrEvent("onXhrLoad"));
        });

        xhr.addEventListener("loadend", (event) => {
            try {
                em.safeWrapEvent(() => {
                    this.onXhrLoadEnd(event);
                }, event, () => this.descriptionForXhrEvent("onXhrLoadEnd"));
            } catch (error) {
                this.onError(error);
            }
        });

        xhr.addEventListener("error", (event) => {
            em.safeWrapEvent(() => {
                // Get error details from XHR (event.error is usually null for XHR errors)
                const status = this.readableStatus(); // event.target.status;
                const readyState = this.readableReadyState(); // event.target.statusText;
                const responseText = this.responseText(); // event.target.responseText;

                // Create an Error object with detailed message like the parent class does
                const errorMessage = `XHR error: status: ${status} (${readyState}), response: ${responseText || "none"}`;
                const error = new Error(errorMessage);

                this.onXhrError(error);
            }, event, () => this.descriptionForXhrEvent("onXhrError"));
        });

        xhr.addEventListener("abort", (event) => {
            em.safeWrapEvent(() => {
                this.onXhrAbort(event);
            }, event, () => this.descriptionForXhrEvent("onXhrAbort"));
        });

        xhr.addEventListener("timeout", (event) => {
            // Same guard as loadend: onXhrTimeout THROWS a descriptive error
            // when the request has no onRequestError delegate, and
            // safeWrapEvent does not catch — the throw escaped the event
            // listener as an unhandled window error (debugger break /
            // pageerror) even though callers get their failure via the
            // loadend path anyway. Route it to onError like loadend does.
            try {
                em.safeWrapEvent(() => {
                    const error = new Error(this.timeoutErrorMessage());
                    console.warn(this.logPrefix(), error.message, "\n", this.descriptionJson());
                    this.onXhrTimeout(error);
                }, event, () => this.descriptionForXhrEvent("onXhrTimeout"));
            } catch (error) {
                this.onError(error);
            }
        });

        // For GET and HEAD requests, don't send a body (even if it's undefined/null)
        // This prevents Firebase from returning 400 errors
        const methodsWithoutBody = ["GET", "HEAD", "DELETE"];
        this.setSentAt(Date.now());
        if (methodsWithoutBody.includes(options.method.toUpperCase())) {
            xhr.send();
        } else {
            xhr.send(options.body);
        }
        this.startStallWatch();

        await this.xhrPromise(); // wait for the request to complete
    }

    /**
   * @category XHR
   * @description Whether the attempt that just finished ended in an error - a
   * transport-level error, or an error status code.
   * @returns {Boolean}
   */
    didAttemptFail () {
        return Boolean(this.hasErrorStatusCode() || this.error());
    }

    /**
   * @category XHR
   * @description Whether the failed attempt that just finished should be sent
   * again. Automatic retry is opt-in per request (see the maxRetries slot), so
   * this is false by default no matter what the error was.
   * @returns {Boolean}
   */
    shouldRetryAfterAttempt () {
        if (!this.didAttemptFail()) {
            return false;
        }

        if (this.isRetryableUnansweredFailure()) {
            return true;
        }

        if (this.maxRetries() < 1) {
            return false; // automatic retry not enabled for this request
        }

        if (this.hasExceededMaxRetries()) {
            return false;
        }

        return this.shouldAutoRetryForCurrentError();
    }

    /**
   * @category XHR
   * @description Waits out the backoff delay before the next attempt.
   * @returns {Promise}
   */
    async asyncWaitForRetryDelay () {
        const seconds = this.currentRetryDelaySeconds();
        console.log(this.logPrefix(), "retrying in " + seconds + " seconds (retry "
            + (this.retryCount() + 1) + " of " + this.maxRetries() + ")");
        this.setIsWaitingToRetry(true);
        await new Promise((resolve) => this.addTimeout(resolve, seconds * 1000));
        this.setIsWaitingToRetry(false);
    }

    /**
   * @category XHR
   * @description Clears the per-attempt state so another attempt can be sent.
   * Deliberately leaves completionPromise and didAbort alone: the completion
   * promise spans all attempts, and an aborted request is never retried.
   * @returns {SvXhrRequest}
   */
    prepareForRetryAttempt () {
        this.setRetryCount(this.retryCount() + 1);
        this.setError(null);
        this.setDidTimeout(false);
        this.setXhr(null);
        this.setXhrPromise(null);
        this.setStatus("retrying");
        return this;
    }

    /**
   * @category XHR
   * @description Classifies the final outcome and tells the caller once. These
   * delegate messages and the completionPromise resolution must happen exactly
   * once per asyncSend(), after the LAST attempt - a caller that saw
   * onRequestFailure for attempt 1 would give up while a retry was still in flight.
   */
    finishAfterFinalAttempt () {
        // only have a status error
        if (this.didAttemptFail()) {
            // If we don't already have an error set by onXhrError, create one
            if (!this.error()) {
                const m = JSON.stringify(this.readableJsonState(), null, 2);
                this.setError(new Error(m));
            }
            this.setStatus("Failed: " + this.causeOfError());

            this.sendDelegateMessage("onRequestFailure", [this]);
        } else {
            this.setStatus("Succeeded");
            this.sendDelegateMessage("onRequestSuccess", [this]);
        }

        this.sendDelegateMessage("onRequestComplete", [this]);

        // Resolve the completion promise to signal the request is done
        this.completionPromise().callResolveFunc();
    }

    /**
   * @category XHR
   * @description Called when the XHR loadstart event is fired
   * @param {ProgressEvent} event
   */
    onXhrLoadStart (/*event*/) {
        this.setStatus("request started");
        this.sendDelegateMessage("onRequestBegin", [this]);
    }

    /**
   * @category XHR
   * @description Called when the XHR progress event is fired
   * @param {ProgressEvent} event
   */
    onXhrProgress (/*event*/) {
    /*
    const txt = event.currentTarget.responseText;
    const latestString = txt.substr(txt.length - event.loaded, event.loaded);
    console.log(this.logPrefix(), ".onXhrProgress() read [" + latestString + "]");
    */
        this.setLastProgressTime(Date.now());
        this.setDidReceiveBytes(true);
        this.setStatus("progress: " + this.contentByteCount() + " bytes");
        this.sendDelegateMessage("onRequestProgress", [this]);
    }

    // --- stall watch (streamed responses) ---

    isStallWatched () {
        return Type.isNumber(this.stallTimeoutPeriodInMs());
    }

    /**
   * @description The native XHR timeout counts total time, which would cut off
   * a long reply still streaming; a stall-watched request leaves it off.
   * @returns {Number}
   */
    xhrTimeoutPeriodInMs () {
        return this.isStallWatched() ? 0 : this.timeoutPeriodInMs();
    }

    /**
   * @description The silence allowed right now: the full timeout while waiting
   * for the first byte, the stall period once the reply is arriving.
   * @returns {Number}
   */
    currentSilenceLimitInMs () {
        return this.didReceiveBytes() ? this.stallTimeoutPeriodInMs() : this.timeoutPeriodInMs();
    }

    startStallWatch () {
        if (this.isStallWatched()) {
            this.setLastProgressTime(Date.now());
            this.armStallWatch(this.timeoutPeriodInMs());
        }
    }

    armStallWatch (ms) {
        this.addTimeout(() => this.checkForStall(), ms, "stallWatch");
    }

    /**
   * @description Progress only stamps the time (no timer churn per chunk);
   * the watch wakes, and re-arms for the remainder until the silence runs out.
   */
    checkForStall () {
        if (!this.isActive()) {
            return;
        }
        const remaining = this.lastProgressTime() + this.currentSilenceLimitInMs() - Date.now();
        if (remaining > 0) {
            this.armStallWatch(remaining);
            return;
        }
        this.onStall();
    }

    /**
   * @description Fails the stalled attempt the way a native timeout does: the
   * XHR ends (loadend settles the attempt; onXhrAbort ignores this abort), then
   * the timeout error is reported — so a delegate that aborts in response finds
   * nothing active, as after a native timeout.
   */
    onStall () {
        this.setIsAbortingStalledAttempt(true);
        this.xhr().abort();
        this.setIsAbortingStalledAttempt(false);
        try {
            this.onXhrTimeout(new Error(this.timeoutErrorMessage()));
        } catch (error) {
            this.onError(error);
        }
    }

    // --- status and error handling ---

    statusCode () {
        const xhr = this.xhr();
        return xhr ? xhr.status : null;
    }

    statusText () {
        const xhr = this.xhr();
        return xhr ? xhr.statusText : null;
    }

    errorFromStatusCode () {
        const xhr = this.xhr();
        if (!xhr) {
            return null;
        }
        return xhr.status;
    }

    hasError () {
        return this.error() !== null || this.hasErrorStatusCode();
    }

    hasErrorStatusCode () {
        const xhr = this.xhr();
        if (!xhr) {
            return false;
        }
        return xhr.status >= 300;
    }

    /**
     * @description Whether the given status code was declared a normal outcome
     * for this request via setExpectedErrorStatusCodes(). Used to keep expected
     * non-2xx responses out of the error log; see the slot's documentation.
     * @param {Number} statusCode
     * @returns {Boolean}
     * @category Helpers
     */
    isExpectedErrorStatusCode (statusCode) {
        const expected = this.expectedErrorStatusCodes();
        if (expected === null) {
            return false;
        }
        return expected.includes(statusCode);
    }

    responseXmlError () {
        const text = this.responseText();
        try {
            if (text.startsWith("<?xml")) {
                if (text.includes("<Error>")) { // TODO: be more careful about response size...
                    // DOMParser is browser-only - skip XML parsing in Node.js
                    if (typeof DOMParser !== "undefined") {
                        // parse XML and extract error message
                        const xml = new DOMParser().parseFromString(text, "text/xml");
                        const errorMessage = xml.querySelector("Error").textContent;
                        if (errorMessage) {
                            return errorMessage;
                        }
                        return false;
                    } else {
                        // In Node.js, do simple regex extraction
                        const errorMatch = text.match(/<Error>(.*?)<\/Error>/);
                        if (errorMatch && errorMatch[1]) {
                            return errorMatch[1];
                        }
                    }
                }
            }
        } catch (error) {
            // ignore
            console.error("**ERROR**:", this.logPrefix(), "responseXmlError() error: " + error.message);
        }
        return null;
    }

    responseJsonError () {
        const text = this.responseText();
        try {
            // see if there is a json error message
            if (text.length < 1024) { // so we don't try to parse a huge response
                const json = JSON.parse(text);

                // Check for various common error structures
                // 1. Direct error string: { error: "message" }, with any
                // per-field details (Krea: { error: "Validation failed",
                // details: [{ field, message }] }) — without them a 422 does
                // not say which field failed.
                if (typeof json.error === "string" && json.error) {
                    return json.error + this.jsonErrorDetailsSuffix(json.details);
                }

                // 2. Nested error object: { error: { message: "message" } }
                if (json.error && typeof json.error === "object" && json.error.message) {
                    return json.error.message;
                }

                // 3. Direct message field: { message: "error message" }
                if (typeof json.message === "string" && json.message) {
                    return json.message;
                }

                // 4. Error array: { errors: [{message: "message"}] }
                if (Array.isArray(json.errors) && json.errors.length > 0) {
                    const firstError = json.errors[0];
                    if (typeof firstError === "string") {
                        return firstError;
                    }
                    if (firstError.message) {
                        return firstError.message;
                    }
                }

                // 5. If error is an object but no message field, stringify it
                if (json.error && typeof json.error === "object") {
                    return JSON.stringify(json.error);
                }
            }
        } catch (error) {
            console.error("**ERROR**:", this.logPrefix(), "responseJsonError() error: " + error.message);
            // ignore
        }
        return null;
    }

    /**
     * @description Formats an error body's per-field `details` array as
     * " (field: message; …)", or "" when there are none.
     * @param {Array<Object>} details - Entries like { field, message }.
     * @returns {string}
     * @category Errors
     */
    jsonErrorDetailsSuffix (details) {
        if (!Array.isArray(details) || details.length === 0) {
            return "";
        }
        const parts = details.map(d => (d && d.field ? d.field + ": " : "") + (d && d.message ? d.message : JSON.stringify(d)));
        return " (" + parts.join("; ") + ")";
    }

    /**
   * @category XHR
   * @description Called when an error occurs
   * @param {Error} error
   */
    onError (error) {
        this.setError(error);
        this.setStatus("ERROR: " + error.message);
        this.sendDelegateMessage("onRequestError", [this, error]);
    }

    /**
   * @category XHR
   * @description Called when the XHR load event is fired (successful completion only)
   * @param {Event} event
   */
    onXhrLoad (/*event*/) {
    // This fires only on successful completion (status 200-299)
    // We can use this for success-specific logic if needed
    // Currently most logic is in loadend which fires for all completions
    }

    /**
   * @category XHR
   * @description Called when the XHR loadend event is fired
   * @param {Event} event
   */
    onXhrLoadEnd (/*event*/) {

        if (this.didAbort()) {
            return;
        }

        // Note: loadend fires for all completed requests, including those with error status codes.
        // HTTP error status codes (4xx, 5xx) are NOT XHR errors - they are successful XHR
        // completions that returned an error status. We record the error state by setting the
        // error slot, but we don't call onXhrError() which is reserved for network-level failures.
        //
        // The error slot gets set in asyncSend() after this promise resolves.

        if (this.hasErrorStatusCode()) {
            if (!SvPlatform.isOnline()) {
                // This is a true network error - connection is down
                this.onXhrError(new Error("Internet connection down."));
            } else {
                // HTTP error status codes are not XHR errors - they're successful requests
                // that returned an error status. We still want to extract and record detailed
                // error information in the error slot for later use in asyncSend().

                const statusCode = this.xhr().status;
                const fullStatus = this.fullNameForXhrStatusCode(statusCode);

                if (!this.isExpectedErrorStatusCode(statusCode)) {
                    console.warn(this.logPrefix(), "HTTP error:", fullStatus, "URL:", this.url());
                }

                // Try to extract an error message from the response — but only for
                // text-based responses. For blob/arraybuffer responseTypes the body
                // isn't readable as text (responseText() returns a placeholder like
                // "[Binary blob data]"), so attempting to JSON/XML-parse it throws.
                let errorMessage = fullStatus;
                const isTextResponse = this.responseType() === "" || this.responseType() === "text";
                if (isTextResponse) {
                    const contentType = this.xhr().getResponseHeader("Content-Type");
                    if (contentType && contentType.includes("application/json")) {
                        const errorMessageInJson = this.responseJsonError();
                        if (errorMessageInJson) {
                            errorMessage = errorMessageInJson + ". (json.error) " + fullStatus;
                        }
                    } else if (contentType && contentType.includes("text/xml")) {
                        const errorMessageInXml = this.responseXmlError();
                        if (errorMessageInXml) {
                            errorMessage = errorMessageInXml + ". (xml.error) " + fullStatus;
                        }
                    }
                }

                // Set the error slot directly without calling onXhrError()
                // This records the error state without triggering error event behavior
                this.setError(new Error(errorMessage));
            }
        }

        this.xhrPromise().callResolveFunc();
    }

    responseText () {
        const xhr = this.xhr();
        if (!xhr) {
            return null;
        }

        // Only access responseText for text-based responses
        if (this.responseType() === "" || this.responseType() === "text") {
            return xhr.responseText;
        }

        // For other response types, return a description
        if (this.responseType() === "blob") {
            return "[Binary blob data]";
        } else if (this.responseType() === "arraybuffer") {
            return "[Binary array buffer]";
        }

        return null;
    }

    /**
   * @category XHR
   * @description Gets the response data from the XHR
   * @returns {string|ArrayBuffer|Blob|Document|Object|null} The response data based on responseType
   */
    response () {
        const xhr = this.xhr();
        if (!xhr) {
            return null;
        }
        return xhr.response;
    }

    /**
   * @category XHR
   * @description Gets the MIME type from the response Content-Type header
   * @returns {string|null} The MIME type (e.g., "application/json", "image/png") or null if not available
   */
    responseMimeType () {
        const xhr = this.xhr();
        if (!xhr) {
            return null;
        }

        const contentType = xhr.getResponseHeader("Content-Type");
        if (!contentType) {
            return null;
        }

        // Extract just the MIME type portion (before semicolon for charset)
        // Example: "application/json; charset=utf-8" -> "application/json"
        return contentType.split(";")[0].trim();
    }

    /**
   * @category XHR
   * @description Retries the request
   */
    retryRequest () {
        this.prepareForRetryAttempt();
        this.setCompletionPromise(null); // asyncSend() makes a fresh one
        this.asyncSend();
    }

    /**
   * @category XHR
   * @description Copies the body to the clipboard
   * @returns {SvAiRequest}
   */
    copyBody () {
        this.body().asyncCopyToClipboard();
        return this;
    }

    /**
   * @category XHR
   * @description Copies the response text to the clipboard
   * @returns {SvAiRequest}
   */
    copyResponseText () {
        this.responseText().asyncCopyToClipboard();
        return this;
    }

    /**
   * @description Called when the error slot is updated
   * @param {Error} oldValue
   * @param {Error} newValue
   */
    didUpdateSlotError (oldValue, newValue) {
        if (newValue) {
            this.setStatus("ERROR: " + newValue.message);
        }
    }

    // --- retry helpers (used by the asyncSend() attempt loop) ---

    hasExceededMaxRetries () {
        return this.retryCount() >= this.maxRetries();
    }

    currentRetryDelaySeconds () {
    // calculate the current retry delay based on the retry count and the retry delay seconds
        const count = this.retryCount();
        const d = this.retryDelaySeconds();
        const f = 2; // exponential backoff factor
        const nd = (d * f).randomBetween(d * f * count); // random spot between the next two exponential points
        return nd;
    }

    // -----------------------------------------------------------------------------

    /**
   * @category XHR
   * @description Called when the XHR error event is fired
   * @param {Error} e
   */
    onXhrError (e) {
        const msg = e.message;
        this.setError(e);
        this.setStatus("ERROR: " + msg);
        console.warn("=== ERROR while sending", this.logPrefix(), " === \n" + this.description() + "\n=====================================================\n");

        //const didHandle =
        this.sendDelegateMessage("onRequestError", [this, e]);

        if (e) {
            console.warn("**WARNING**:", this.logPrefix(), this.svDebugId() + " " + e.message);
        }
        return this;
    }


    /**
   * @category XHR
   * @description Called when the XHR abort event is fired
   * @param {Event} event
   */
    onXhrAbort (/*event*/) {
        if (this.isAbortingStalledAttempt()) {
            return; // the stall watch's own abort (onStall); loadend settles it
        }
        this.setDidAbort(true);
        this.setStatus("aborted");
        this.sendDelegateMessage("onRequestAbort");
        // Abort often follows an error that already settled these promises.
        this.xhrPromise().callRejectFuncIfPending(new Error("aborted"));

        // Also resolve the completion promise when aborted
        this.completionPromise().callResolveFuncIfPending();
    }

    /**
   * @category XHR
   * @description Called when the XHR timeout event is fired
   * @param {Error} error - The timeout error
   */
    timeoutErrorMessage () {
        const url = this.displayUrl();
        const suffix = url ? " (" + url + ")" : "";
        if (this.isStallWatched() && this.didReceiveBytes()) {
            const stallSeconds = Math.round(this.stallTimeoutPeriodInMs() / 1000);
            return "Request timed out: the reply stopped arriving for " + stallSeconds + " seconds" + suffix;
        }
        const seconds = Math.round(this.timeoutPeriodInMs() / 1000);
        return "Request timed out after " + seconds + " seconds" + this.waitedDescription() + suffix;
    }

    /**
     * @description How long the attempt had been out, when that differs from
     * the period set: a timeout that fires early (seen on a busy table
     * worker, 2026-10-27) says so.
     * @returns {String} "" or " (sent 7.1 s ago)"
     * @category Timeout
     */
    waitedDescription () {
        if (!this.sentAt()) {
            return "";
        }
        const waitedMs = Date.now() - this.sentAt();
        const isAsSet = Math.abs(waitedMs - this.timeoutPeriodInMs()) < 1000;
        return isAsSet ? "" : " (sent " + (waitedMs / 1000).toFixed(1) + " s ago)";
    }

    timeoutCause () {
        if (this.isStallWatched() && this.didReceiveBytes()) {
            return `Request timeout (no data for ${this.stallTimeoutPeriodInMs() / 1000} seconds mid-reply)`;
        }
        return `Request timeout (exceeded ${this.timeoutPeriodInMs() / 1000} seconds)`;
    }

    displayUrl () {
        const raw = this.url();
        if (!Type.isString(raw) || raw.length === 0) {
            return "";
        }
        try {
            const parsed = new URL(raw);
            return this.urlWithoutQuery(this.proxiedTargetUrl(parsed) || (parsed.origin + parsed.pathname));
        } catch (e) {
            const q = raw.indexOf("?");
            return q === -1 ? raw : raw.slice(0, q);
        }
    }

    proxiedTargetUrl (parsed) {
        for (const value of parsed.searchParams.values()) {
            if (/^https?:\/\//i.test(value)) {
                return value;
            }
        }
        return null;
    }

    urlWithoutQuery (urlString) {
        try {
            const parsed = new URL(urlString);
            return parsed.origin + parsed.pathname;
        } catch (e) {
            const q = String(urlString).indexOf("?");
            return q === -1 ? String(urlString) : String(urlString).slice(0, q);
        }
    }

    onXhrTimeout (error) {
        assert(error instanceof Error, "onXhrTimeout error not instance of Error");

        if (!SvPlatform.isOnline()) {
            error.message = "Internet connection down. " + error.message;
        }

        this.setDidTimeout(true);
        this.setError(error);

        console.log(this.logPrefix(), "----------------------------------------");
        this.setStatus("ERROR: " + error.message);
        console.error("**ERROR**:", this.logPrefix(), ".onXhrTimeout" + error.message);
        this.sendDelegateMessage("onRequestTimeout", [this, error]);

        if (error) {
            console.warn("**WARNING**:", this.logPrefix(), this.svDebugId() + " " + error.message);
        }

        if (!this.sendDelegateMessage("onRequestError", [this, error])) {
        // no onRequestError delegate, so throw a descriptive error
            this.throwDescriptiveError(this.causeOfError() + ". ");
        }
    }

    throwDescriptiveError (prefix = "") {
        const error = new Error(this.descriptiveErrorMessage(prefix));
        throw error;
    }

    descriptiveErrorMessage (prefix = "") {
        const json = {
            method: (typeof this.method === "function") ? this.method() : undefined,
            url: this.url(),
            requestId: (typeof this.requestId === "function") ? this.requestId() : undefined,
            status: this.readableStatus(),
            readyState: this.readableReadyState(),
            error: this.error()?.message,
            responseText: this.responseText(),
            shouldAutoRetry: this.shouldAutoRetryForCurrentError()
        };

        if (this.didTimeout()) {
            json.didTimeout = true;
            json.timeoutPeriod = this.timeoutPeriodInMs() / 1000 + " seconds";
        }
        return prefix + JSON.stringify(json, null, 2);
    }

    // -----------------------------------------------------------------------------

    readableStatus () {
        const xhr = this.xhr();
        if (!xhr) {
            return null;
        }
        return this.fullNameForXhrStatusCode(xhr.status);
    }

    readableReadyState () {
        const xhr = this.xhr();
        if (!xhr) {
            return null;
        }
        return this.nameForXhrReadyState(xhr.readyState);
    }

    readableJsonState () {
        const xhr = this.xhr();

        if (!xhr) {
            return null;
        }

        const json = {
            readableReadyState: this.readableReadyState(),
            readableStatus: this.readableStatus(),
            statusText: xhr.statusText
        };

        if (this.error()) {
            json.error = this.error().message;
        }


        // Handle response based on responseType
        if (this.responseType() === "" || this.responseType() === "text") {
            if (xhr.responseText) {
                const maxLength = 1000;
                if (xhr.responseText.length < maxLength) {
                    json.responseText = xhr.responseText;
                } else {
                    json.responseText = xhr.responseText.substring(0, maxLength) + "...";
                }
                json.responseByteCount = xhr.responseText.length;
            } else {
                json.note = "[no response text yet]";
            }
        } else if (this.responseType() === "blob" && xhr.response) {
            json.responseType = "blob";
            json.responseByteCount = xhr.response.size || 0;
            json.note = `[Binary blob: ${xhr.response.type || "unknown type"}]`;
        } else if (this.responseType() === "arraybuffer" && xhr.response) {
            json.responseType = "arraybuffer";
            json.responseByteCount = xhr.response.byteLength || 0;
            json.note = "[Binary array buffer]";
        } else {
            json.note = "[no response data yet]";
        }

        return json;
    }

    /**
   * @category XHR
   * @description Returns a brief description of an XHR status code
   * @param {number} statusCode
   * @returns {string}
   */
    nameForXhrStatusCode (statusCode) {
        const map = this.statusCodeMap();
        const entry = map.get(statusCode);
        return entry ? entry.name : "Unknown status";
    }

    shouldAutoRetryForXhrStatusCode (statusCode) {
        const map = this.statusCodeMap();
        const entry = map.get(statusCode);
        return entry ? entry.shouldAutoRetry : false;
    }

    /**
   * @category XHR
   * @description Returns a full description of an XHR status code
   * @param {number} statusCode
   * @returns {string}
   */
    fullNameForXhrStatusCode (statusCode) {
        return statusCode + " (" + this.nameForXhrStatusCode(statusCode) + ")";
    }

    /**
   * @category Stopping
   * @description Returns true if the error is recoverable
   * @returns {boolean}
   */
    /**
   * @category XHR
   * @description Whether this failure left no response at all — status 0, no
   * byte received, not an abort — and may be sent once more
   * (retriesUnansweredFailureOnce).
   * @returns {Boolean}
   */
    isRetryableUnansweredFailure () {
        if (!this.retriesUnansweredFailureOnce() || this.retryCount() > 0 || this.didAbort() || this.didReceiveBytes()) {
            return false;
        }
        const xhr = this.xhr();
        if (!xhr || xhr.status !== 0) {
            return false;
        }
        try {
            const text = xhr.responseText;
            return !text || text.length === 0;
        } catch {
            return false; // not a text response: don't guess
        }
    }

    shouldAutoRetryForCurrentError () {
    // Check if this was a timeout - timeouts are often transient and worth retrying
        if (this.didTimeout()) {
            return true;
        }

        // Check if this was an abort - aborts should not be retried
        if (this.didAbort()) {
            return false;
        }

        // For other errors, check the status code
        const xhr = this.xhr();
        if (xhr) {
            return this.shouldAutoRetryForXhrStatusCode(xhr.status);
        }

        return false;
    }


    /**
   * @category XHR
   * @description Returns a map of XHR status codes to their names
   * @returns {Map}
   */
    statusCodeMap () {
        const xhrStatuses = {
            0:   { name: "Request failed: Aborted, Network Error, or CORS Blocked", shouldAutoRetry: true },
            100: { name: "Continue", shouldAutoRetry: false },
            101: { name: "Switching Protocols", shouldAutoRetry: false },
            200: { name: "OK - Request successful", shouldAutoRetry: false },
            201: { name: "Created - Resource created", shouldAutoRetry: false },
            202: { name: "Accepted - Processing pending", shouldAutoRetry: false },
            204: { name: "No Content - Success, no body", shouldAutoRetry: false },
            301: { name: "Moved Permanently", shouldAutoRetry: false },
            302: { name: "Found - Temporary redirect", shouldAutoRetry: false },
            304: { name: "Not Modified", shouldAutoRetry: false },
            307: { name: "Temporary Redirect", shouldAutoRetry: false },
            308: { name: "Permanent Redirect", shouldAutoRetry: false },
            400: { name: "Bad Request", shouldAutoRetry: false },
            401: { name: "Unauthorized", shouldAutoRetry: false },
            402: { name: "Payment Required", shouldAutoRetry: false },
            403: { name: "Forbidden", shouldAutoRetry: false },
            404: { name: "Not Found", shouldAutoRetry: false },
            405: { name: "Method Not Allowed", shouldAutoRetry: false },
            408: { name: "Request Timeout", shouldAutoRetry: true },
            409: { name: "Conflict", shouldAutoRetry: false },
            429: { name: "Too Many Requests", shouldAutoRetry: true },
            500: { name: "Internal Server Error", shouldAutoRetry: true },
            502: { name: "Bad Gateway", shouldAutoRetry: true },
            503: { name: "Service Unavailable", shouldAutoRetry: true },
            504: { name: "Gateway Timeout", shouldAutoRetry: true }
        };

        return new Map(Object.entries(xhrStatuses).map(([k, v]) => [Number(k), v]));
    }

    /**
   * @category XHR
   * @description Returns a brief description of an XHR readyState
   * @param {number} readyState
   * @returns {string}
   */
    nameForXhrReadyState (readyState) {
    /**
     * This function returns a brief description of an XHR readyState.
     *
     * @param {number} readyState - The XHR readyState value.
     * @returns {string} - A brief description of the state, or "Unknown state".
     */

        const xhrStates = {
            0: "Request not initialized",
            1: "Server connection established",
            2: "Request received",
            3: "Processing request",
            4: "Request finished"
        };

        return readyState + " (" + (xhrStates[readyState] || "Unknown ready state") + ")";
    }

    // -----------------------------------------------------------------------------


    /**
   * @category XHR
   * @description Returns true if the request is successful
   * @returns {boolean}
   */
    isSuccess () {
        const isStatusCodeSuccess = this.xhr().status >= 200 && this.xhr().status < 300;
        const isReadyStateSuccess = this.xhr().readyState === 4;
        return isStatusCodeSuccess && isReadyStateSuccess;
    }

    /**
   * @category XHR
   * @description Returns true if the request is active
   * @returns {boolean}
   */
    isActive () {
        const xhr = this.xhr();
        if (xhr) {
            const state = xhr.readyState;
            return (state >= 1 && state <= 3);
        }
        return false;
    }

    /**
   * @category XHR
   * @description Aborts the request
   * @returns {SvAiRequest}
   */
    abort () {
        if (this.isActive()) {
            this.xhr().abort();
        } else if (this.isWaitingToRetry()) {
            // Between attempts there is no XHR to cancel, and without this an
            // abort during the backoff window would be silently ignored and the
            // next attempt sent anyway. The previous attempt's xhrPromise has
            // already settled, so onXhrAbort()'s reject of it is a no-op.
            this.onXhrAbort();
        }
        return this;
    }

    /**
   * @category XHR
   * @description Shuts down the request
   * @returns {SvAiRequest}
   */
    shutdown () {
        this.abort();
        return this;
    }

    // --- error handling ---

    /**
   * @category XHR
   * @description Returns a string describing the cause of the error
   * @returns {string}
   */

    causeOfError () {
        const xhr = this.xhr();
        if (!xhr) {
            return "No XHR object available";
        }

        const status = xhr.status;
        const readyState = xhr.readyState;
        const error = this.error();
        const responseText = this.responseText();

        const causes = [];

        if (!SvPlatform.isOnline()) { // NOTE: we assume this method is called at time of error
            causes.push("Internet connection down.");
        }

        // Check for timeout first (most specific)
        if (this.didTimeout()) {
            causes.push(this.timeoutCause());
        }

        // Network and connection issues
        else if (status === 0) {
            if (this.didAbort()) {
                causes.push("request was aborted");
            } else if (readyState === 0) {
                causes.push("request not initialized");
            } else {
            // Status 0 with non-zero readyState indicates network failure
                causes.push("network error (possible causes: CORS blocked, connection refused, SSL/TLS error, offline)");
            }
        }

        // HTTP error statuses
        else if (status >= 300 && status < 400) {
            causes.push(`redirect error (${this.fullNameForXhrStatusCode(status)})`);
        } else if (status >= 400 && status < 500) {
            causes.push(`client error (${this.fullNameForXhrStatusCode(status)})`);
        } else if (status >= 500) {
            causes.push(`server error (${this.fullNameForXhrStatusCode(status)})`);
        }

        // Connection state issues
        if (readyState > 0 && readyState < 4 && status !== 0 && !this.didTimeout()) {
            causes.push("incomplete request (connection may have dropped)");
        }

        // Include error message if available (but avoid duplicating timeout message)
        if (error && !this.didTimeout()) {
            const errorMsg = error.message || error.toString();
            if (errorMsg && !causes.some(c => c.includes(errorMsg))) {
                causes.push(`error: "${errorMsg}"`);
            }
        }

        // Check for empty response on success status
        if (status >= 200 && status < 300 && !responseText) {
            causes.push("successful status but empty response");
        }

        // Provide specific guidance for common issues
        const pageUrl = SvPlatform.pageUrl();
        if (status === 0 && pageUrl && pageUrl.protocol === "file:" && !this.didTimeout() && !this.didAbort()) {
            causes.push("file:// protocol detected - XMLHttpRequest may be blocked");
        }

        return causes.length > 0 ? causes.join("; ") : "unknown error";
    }

    /**
     * @description The messages this sends its delegate (sendDelegateMessage
     * warns on one the protocol does not declare).
     * @returns {Protocol}
     * @category Delegation
     */
    delegateProtocol () {
        return SvXhrRequestDelegateProtocol;
    }

}).initThisClass();
