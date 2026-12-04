/**
 * @module library.services.AiServiceKit
 */

"use strict";

/**
 * @class SvAiRequest
 * @extends SvStorableNode
 * @classdesc Wrapper for request to API service that manages streaming the response and checking for various errors.
 *
 * Delegate protocol:
 *
 *   onRequestBegin(request)
 *   onRequestComplete(request)
 *   onRequestError(request, error)
 *
 *   onStreamStart(request)
 *   onStreamData(request, newContent)
 *   onStreamEnd(request)
 *
 * Delegate can get info via:
 *
 *   request.fullContent()
 *   request.status()
 *   request.error()
 *
 */

(class SvAiRequest extends SvStorableNode {

    initPrototypeSlots () {
    /**
     * @member {Object} delegate - Optional reference to object that owns request
     */
        {
            const slot = this.newSlot("delegate", null);
            slot.setSlotType("Object");
        }

        /**
     * @member {SvXhrRequest} currentXhrRequest - The current XHR request being used
     */
        {
            const slot = this.newSlot("currentXhrRequest", null);
            slot.setSlotType("SvXhrRequest");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Array} xhrRequestHistory - History of XHR requests for continuations
     */
        {
            const slot = this.newSlot("xhrRequestHistory", null);
            slot.setSlotType("Array");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {SvAiChatModel} model - The model the request is for.
     */
        {
            const slot = this.newSlot("chatModel", null);
            slot.setSlotType("SvAiChatModel");
        }

        /**
     * @member {Boolean} needsProxy - Whether the request needs a proxy.
     */
        {
            const slot = this.newSlot("needsProxy", true);
            slot.setCanInspect(true);
            slot.setCanEditInspection(false);
            slot.setDuplicateOp("duplicate");
            slot.setInspectorPath(this.svType());
            slot.setIsSubnodeField(true);
            slot.setShouldStoreSlot(true);
            slot.setSlotType("Boolean");
            slot.setSyncsToView(true);
        }

        /**
     * @member {Object} bodyJson - Contains the model choice and messages.
     */
        {
            const slot = this.newSlot("bodyJson", null);
            slot.setSlotType("JSON Object");
            slot.setShouldStoreSlot(true);
            // A request body is the whole conversation (a GM request runs to
            // ~150k tokens): checking it is plain JSON walked all of it on
            // every set, 0.7 s and more on a table worker, stalling the
            // Narrator's audio (2026-11-04). It is built here, from JSON.
            slot.setValidatesOnSet(false);
        }
        {
            // Whether the CURRENT body has been through the provider's
            // prepareToSendRequest. Not stored; reset by setBodyJson.
            const slot = this.newSlot("hasPreparedBody", false);
            slot.setSlotType("Boolean");
        }

        /**
     * @member {String} body - The request body as a string.
     */
        {
            const slot = this.newSlot("body", null);
            slot.setCanInspect(true);
            slot.setCanEditInspection(false);
            slot.setInspectorPath(this.svType() + "/body");
            slot.setIsSubnodeField(true);
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
        }

        /**
     * @member {Object} json - The request body as a JSON object.
     */
        {
            const slot = this.newSlot("json", null);
            slot.setSlotType("JSON Object");
        }


        /**
     * @member {Boolean} isStreaming - Whether the request is streaming.
     */
        {
            const slot = this.newSlot("isStreaming", false);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(true);
        }

        {
            const slot = this.newSlot("requestBeganAtMs", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Number} requestEndedAtMs - when the response finished arriving.
     * Stamped on the completing path only, so a continuation (a request that
     * ran out of tokens and is still going) leaves it null until it truly ends
     * and elapsedSeconds() keeps counting.
     */
        {
            const slot = this.newSlot("requestEndedAtMs", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        {
            const slot = this.newSlot("usageJson", null);
            slot.setSlotType("JSON Object");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Number} vendorCostUsd - what we expect the VENDOR to bill us
     * for this request, in USD, before the account markup. Not from the
     * provider: no AI API reports dollars, only tokens. Our proxy settles the
     * real usage against its rate table and reports the result on the response
     * stream (Servers/Firebase/functions/src/routes/proxy.js,
     * writeVendorCostFrame), so this stays null for any request that did not
     * go through it. What the player is actually debited (markup included)
     * lives in the wallet ledger, not here.
     *
     * The full float is kept; the "$" and the four decimals are declared here
     * and applied by the field's visibleValue(), so the inspector and the
     * request-info line render it the same way and neither re-rounds by hand.
     */
        {
            const slot = this.newSlot("vendorCostUsd", null);
            slot.setLabel("Vendor Cost");
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setDisplayPrefix("$");
            slot.setDisplayDecimalPlaces(4); // enough that a cheap request is not "$0.00"
            slot.setIsSubnodeField(true);
            slot.setSyncsToView(true);
        }

        /**
     * @member {Promise} xhrPromise - The promise for the XMLHttpRequest.
     */
        {
            const slot = this.newSlot("xhrPromise", null);
            slot.setSlotType("Promise");
        }

        /**
     * @member {String} requestId - The request ID.
     */
        {
            const slot = this.newSlot("requestId", null);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        /**
     * @member {Number} readIndex - Current read index in the responseText.
     */
        {
            const slot = this.newSlot("readIndex", 0);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        /**
     * @member {Array} readLines - The lines read from the responseText.
     */
        {
            const slot = this.newSlot("readLines", null);
            slot.setSlotType("Array");
        }

        /**
     * @member {Boolean} isContinuation - Whether the request is a continuation.
     */
        {
            const slot = this.newSlot("isContinuation", false);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        /**
     * @member {Number} continuationStartIndex - Where the continued request started in the fullContext (not the responseText).
     */
        {
            const slot = this.newSlot("continuationStartIndex", 0);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        /**
     * @member {String} stopReason - The reason the request stopped.
     */
        {
            const slot = this.newSlot("stopReason", null);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        // timeout period in ms
        {
            const slot = this.newSlot("timeoutPeriodInMs", 4 * 60 * 1000);
            slot.setSlotType("Number");
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
        }

        // A streamed reply fails after this long with no new bytes, not after
        // timeoutPeriodInMs in total: a long reply still arriving is healthy,
        // and the total cap cut such replies off at 4 minutes (2026-10-14).
        // Null = the model's (SvAiChatModel.streamStallTimeoutMs): short for a
        // model that streams its thinking, long for one that thinks silently.
        {
            const slot = this.newSlot("stallTimeoutPeriodInMs", null);
            slot.setSlotType("Number");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Number} retryDelaySeconds - The delay before retrying the request.
     */
        {
            const slot = this.newSlot("retryDelaySeconds", 1);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(false);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Number");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        /**
     * @member {Boolean} rejectsOnFinalError - A caller outside a conversation
     * (a vision query, an image evaluation) awaits asyncSendAndStreamResponse
     * for its answer, so a request that fails for good must reject it. Off by
     * default: a conversation recovers through its delegate (onRequestError)
     * instead, and an HTTP failure used to leave the promise pending for it.
     */
        {
            const slot = this.newSlot("rejectsOnFinalError", false);
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Boolean");
        }

        /**
     * @member {Number} retryCount - Automatic retries attempted so far on this request.
     */
        {
            const slot = this.newSlot("retryCount", 0);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Number");
            slot.setDuplicateOp("duplicate");
        }

        /**
     * @member {Number} maxAutoRetries - Recoverable failures beyond this stop
     * auto-retrying (sustained outage: flooding a struggling service helps no
     * one) and hand the next attempt to the user (recovery affordance).
     */
        {
            const slot = this.newSlot("maxAutoRetries", 4);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Number");
            slot.setDuplicateOp("duplicate");
            slot.setCanEditInspection(true);
        }

        /**
     * @member {Number} maxRetryDelaySeconds - Ceiling on the exponential backoff.
     */
        {
            const slot = this.newSlot("maxRetryDelaySeconds", 60);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(false);
            slot.setSlotType("Number");
            slot.setDuplicateOp("duplicate");
            slot.setCanEditInspection(true);
        }

        /**
     * @member {String} fullContent - The full content of the response.
     */
        {
            const slot = this.newSlot("fullContent", null);
            slot.setInspectorPath(this.svType() + "/fullContent");
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsBlobString(true); // long text spills to a text blob (Record Store §5)
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        {
            const slot = this.newSlot("pendingControlToken", "");
            slot.setSlotType("String");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {SvAnchoredEphemeralBlock} anchoredEphemeralBlock - The
     * conversation's anchored block as this request's body carries it
     * (SvAnchoredEphemeralBlock.inMessageDicts, read before the local fields
     * are stripped), or null. Its delegate commits it to the conversation
     * once a provider accepts the request (onRequestAccepted).
     */
        {
            const slot = this.newSlot("anchoredEphemeralBlock", null);
            slot.setSlotType("SvAnchoredEphemeralBlock");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Boolean} wasAccepted - The provider answered this send: the
     * first visible content arrived, or it completed with none. Reset per
     * send (not per continuation); onRequestAccepted goes out once.
     */
        {
            const slot = this.newSlot("wasAccepted", false);
            slot.setSlotType("Boolean");
            slot.setShouldStoreSlot(false);
        }

        /**
     * @member {Error} error - The error object.
     */
        {
            const slot = this.newSlot("error", null);
            slot.setSlotType("Error");
        }

        /**
     * @member {Error} stopError - The error object.
     */
        {
            const slot = this.newSlot("stopError", null);
            slot.setSlotType("Error");
        }

        /**
     * @member {String} status - The status of the request.
     */
        {
            const slot = this.newSlot("status", "");
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
        }

        /**
     * @member {Boolean} didAbort - Whether the request was aborted.
     */
        {
            const slot = this.newSlot("didAbort", false);
            slot.setInspectorPath(this.svType());
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Boolean");
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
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
     * @member {Action} copyMessagesAction - The action to copy the messages.
     */
        {
            const slot = this.newSlot("copyMessagesAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Copy Messages");
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            slot.setIsSubnodeField(true);
            slot.setActionMethodName("copyMessages");
        }

        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
    }

    initPrototype () {
        this.addProtocol(SvXhrRequestDelegateProtocol); // its XHR request's delegate
    }

    /**
   * Initializes the SvAiRequest instance
   */
    init () {
        super.init();
        this.setIsDebugging(false);
        this.setRequestId(this.puuid());
        this.setTitle("Request");
        this.setXhrRequestHistory([]);
        this.setIsDebugging(true);
    }

    // --- helper accessors ---

    logPrefix () {
        return this.thisClass().svType();
    }

    service () {
        return this.chatModel().service();
    }

    // NOTE: it's not idea for the SvAiRequest to know about the SvConversationMessage or SvConversation class
    // TODO: refactor this later so the prepareToSendRequest() method somehow get the messaage reference
    message () {
        const delegate = this.delegate();
        if (delegate && delegate.isKindOf(SvConversationMessage)) {
            return delegate;
        }
        return null;
    }

    conversation () {
        const message = this.message();
        if (message) {
            return message.conversation();
        }
        return null;
    }

    /**
   * Returns the subtitle for the request
   * @returns {string}
   */
    subtitle () {
        const content = this.fullContent();
        const length = content ? content.length : 0;
        return [length + " bytes", this.status()].join("\n");
    }

    /**
   * @category Login
   * @description Returns the API URL
   * @returns {string}
   */
    apiUrl () {
        return this.service().chatEndpoint();
    }

    /**
   * @category Login
   * @description Returns the API key
   * @returns {Promise<string>}
   */
    async apiKeyOrUserAuthToken () {
        return await this.service().apiKeyOrUserAuthToken();
    }

    /**
   * Returns the request body
   * @returns {string}
   */
    body () {
        return JSON.stringify(this.bodyJson(), null, 2);
    }

    /**
   * Returns the request options
   * @returns {Promise<Object>}
   */
    async requestOptions () {
        const apiKey = await this.apiKeyOrUserAuthToken();
        const json = {
            method: "POST",
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Authorization": `Bearer ${apiKey}`
                //"Accept-Encoding": "identity"
            },
            body: this.body()
        };

        const extraHeaders = this.chatModel().extraHeaders();
        if (extraHeaders) {
            Object.keys(extraHeaders).forEach((key) => {
                json.headers[key] = extraHeaders[key];
            });
        }


        return json;
    }

    /**
   * Asserts that the request is valid
   */
    async asyncAssertValid () {
        if (!this.apiUrl()) {
            throw new Error(this.svType() + " apiUrl missing");
        }

        const token = await this.apiKeyOrUserAuthToken();
        if (!token) {
            throw new Error(this.svType() + " apiKeyOrUserAuthToken missing");
        }
    }

    /**
   * Returns the underlying XMLHttpRequest object from the current XHR request
   * @returns {XMLHttpRequest}
   */
    xhr () {
        const xhrRequest = this.currentXhrRequest();
        return xhrRequest ? xhrRequest.xhr() : null;
    }

    /**
   * Returns the active API URL
   * @returns {Promise<string>|string}
   */
    /**
     * @description The silence a streamed reply is allowed: this request's own
     * limit when set, else its model's.
     * @returns {Number} milliseconds
     * @category Streaming
     */
    activeStallTimeoutPeriodInMs () {
        return this.stallTimeoutPeriodInMs() || this.chatModel().streamStallTimeoutMs();
    }

    async activeApiUrl () {
        let url;
        // Check if subclass has async getApiUrl method
        if (this.getApiUrl) {
            url = await this.getApiUrl();
        } else {
            url = this.apiUrl();
        }
        if (this.needsProxy()) {
            url = SvProxyServers.shared().defaultServer().proxyUrlForUrl(url);
        }
        return url;
    }

    /**
   * Returns the proxy URL
   * @returns {string}
   */
    proxyUrl () {
        const proxyUrl = SvProxyServers.shared().defaultServer().proxyUrlForUrl(this.url());
        return proxyUrl;
    }

    /**
   * Displays the request details
   */
    showRequest () {
        this.logDebug(this.description());
    }

    /**
   * Displays the response details
   */
    showResponse () {
        const json = this.json();
        this.logDebug(" response json: ", json);
        if (json.error) {
            console.error(this.logPrefix(), json.error.message);
        }
    }

    /**
   * Returns a description of the response size
   * @returns {string}
   */
    responseSizeDescription () {
    // For streaming, use fullContent if available, otherwise get from current XHR
        if (this.fullContent()) {
            return SvByteFormatter.clone().setValue(this.fullContent().length).formattedValue();
        }
        const xhr = this.currentXhrRequest();
        if (xhr) {
            return SvByteFormatter.clone().setValue(xhr.contentByteCount()).formattedValue();
        }
        return SvByteFormatter.clone().setValue(0).formattedValue();
    }

    /**
   * Returns the curl command for the request
   * @returns {string}
   */
    curlCommand () {
        // can be useful to debug requests
        const commandParts = [];
        commandParts.push("curl  --insecure \"" + this.activeApiUrl() + '"');
        const headers = this.requestOptions().headers;

        Object.keys(headers).forEach((key) => {
            const value = headers[key];
            commandParts.push(` --header "${key}: ${value}"`);
        });

        const data = JSON.stringify(this.bodyJson());
        commandParts.push(" --data '" + data + "'");
        return commandParts.join(" \\\n");
    }

    /**
   * Returns a description of the request
   * @returns {string}
   */
    description () {
        const json = {
            requestId: this.requestId(),
            options: this.requestOptions(),
            activeApiUrl:  this.activeApiUrl(),
            apiUrl:  this.apiUrl()
            //body: this.bodyJson()
        };
        if (json.options.body) {
            json.options.body = json.options.body.substring(0, 200) + "..."; // cut off at 200 characters
        }
        return JSON.stringify(json, null, 2);
    }

    /**
   * Asserts that the request is ready to stream
   */
    assertReadyToStream () {
        const target = this.delegate();
        if (target) {
            assert(target.onStreamStart);
            assert(target.onStreamData);
            assert(target.onStreamEnd);
        }
    }

    /**
   * Sets up the request for streaming
   * @returns {SvAiRequest}
   */
    setupForStreaming () {
        return this;
    }

    /**
   * Removes our own fields (localMessageFieldNames) from every message dict
   * before send. They are ours (Plans/Cache-Safe Standing View): adapters
   * read them to skip merging ephemeral content into stored history, to keep
   * cache markers off it, and to find an anchored block — but providers
   * reject unknown fields on message objects (Anthropic 400s). Lives HERE on
   * the common send path, not in any adapter's prepareToSendRequest, so
   * adapters that inherit the base no-op prep (OpenAI) are covered too.
   * @returns {SvAiRequest}
   */
    stripLocalMessageFields () {
        const body = this.bodyJson();
        const messages = body ? body.messages : null;
        if (Type.isArray(messages)) {
            messages.forEach((m) => {
                this.localMessageFieldNames().forEach((name) => {
                    if (m && m[name] !== undefined) {
                        delete m[name];
                    }
                });
            });
        }
        return this;
    }

    /**
     * @description The message-dict fields that are ours and never go out:
     * the ephemeral marker, the stable-prefix position
     * (SvAiMessage.markStablePrefix), the stored message's id
     * (SvAiConversation.composeJsonHistory) and the anchored-block markers
     * (SvAnchoredEphemeralBlock.messageDict).
     * @returns {Array<String>}
     */
    localMessageFieldNames () {
        return ["isEphemeral", "stablePrefixLength", "localMessageId", "isAnchoredEphemeral", "isSettledAnchor", "anchorMessageId"];
    }

    /**
     * @description A new body is unprepared, whoever installs it (the
     * conversation composing a request, or a provider's prepare replacing
     * the body with its own shape — Gemini's setBodyJson(geminiBody) lands
     * here mid-prepare, and the flag is set to true right after).
     * @category Request Preparation
     */
    didUpdateSlotBodyJson (/* oldValue, newValue */) {
        this.setHasPreparedBody(false);
    }

    /**
   * Sends the request and streams the response
   * @returns {Promise}
   */

    async asyncSendAndStreamResponse () {
        if (this.isContinuation()) {
            //this.logDebug(" asyncSendAndStreamResponse() isContinuation");
        }

        // Prepare the body ONCE. A retry (retryRequest → here) used to prepare
        // again, and a provider's prepare is not idempotent: Gemini replaces
        // the body (messages → contents) and rewrites the system message in
        // place, so the second pass read `.length` of undefined — every new
        // session died with the error modal whenever Gemini answered
        // "overloaded" (dev, caught by the post-deploy smoke gate 2026-09-14;
        // the same code was on prod). Anthropic's merge + cache markers would
        // also double up. The flag is per body: anything that rebuilds the
        // body must clear it (see setBodyJson).
        if (!this.hasPreparedBody()) {
            this.service().prepareToSendRequest(this); // give anthropic a chance to ensure alternating user/assistant messages
            this.stripLocalMessageFields(); // AFTER prep (merge + cache markers read the flag), before the bytes go out
            this.setHasPreparedBody(true);
        }

        this.setError(null); // clear error (in case we are retrying)
        assert(!this.currentXhrRequest());

        if (!this.isContinuation()) {
            assert(!this.xhrPromise());
            this.setXhrPromise(Promise.clone());
        }

        await this.asyncAssertValid();
        this.assertReadyToStream();

        //this.logDebug("--- URL ---\n", this.activeApiUrl(), "\n-----------");
        //this.logDebug("--- CURL ---\n", this.curlCommand(), "\n-----------");


        this.setIsStreaming(true);
        this.setStatus("streaming");

        this.setupForStreaming();
        this.setReadLines([]);

        // Create a new SvXhrRequest for this request
        const xhrRequest = SvXhrRequest.clone();
        xhrRequest.setTimeoutPeriodInMs(this.timeoutPeriodInMs()); // until the first byte
        xhrRequest.setStallTimeoutPeriodInMs(this.activeStallTimeoutPeriodInMs()); // once the reply is arriving
        xhrRequest.setRetriesUnansweredFailureOnce(true); // a blip before the first byte: nothing was read, send it once more
        this.setCurrentXhrRequest(xhrRequest);
        this.xhrRequestHistory().push(xhrRequest);

        // Get request options and URL asynchronously
        const requestOptions = await this.requestOptions();
        const apiUrl = await this.activeApiUrl();

        // Configure the XHR request
        xhrRequest.setUrl(apiUrl);
        xhrRequest.setMethod("POST");
        xhrRequest.setRequestOptions(requestOptions);
        xhrRequest.setResponseType(""); // "" or "text" is required for streams

        // Set this as the delegate to receive callbacks
        xhrRequest.setDelegate(this);

        // let's print the url and headers here to the console
        //this.logDebug(`API Request - model: ${this.chatModel().title()}, url: ${apiUrl}, headers:`, JSON.stringify(requestOptions.headers, null, 2));
        this.logDebug(`API Request - model: ${this.chatModel().title()}, url: ${apiUrl}`);

        // Estimated input token count for this request. Measured over the
        // COMPACT body JSON (system prompt + messages + tool specs) at
        // chars/4 — the same heuristic as SvAiMessage.tokenCount(). The wire
        // body is pretty-printed, so it isn't used for the estimate (the
        // indentation would inflate it). Actual usage arrives in the
        // response's usage block; this shows the cost BEFORE sending.
        {
            const compactLength = JSON.stringify(this.bodyJson()).length;
            const estTokens = Math.round(compactLength / 4);
            const msgCount = (this.bodyJson() && this.bodyJson().messages) ? this.bodyJson().messages.length : "?";
            console.log(this.logPrefix(), "AI request — model: " + this.chatModel().title() +
                ", messages: " + msgCount +
                ", est. input tokens: ~" + estTokens.toLocaleString() +
                (this.isContinuation() ? " [continuation]" : ""));
        }

        if (!this.isContinuation()) {
            this.setFullContent("");
            this.setPendingControlToken("");
            this.setWasAccepted(false);
        }

        if (!this.isContinuation()) {
            this.setRequestBeganAtMs(Date.now());
            this.sendDelegateMessage("onRequestBegin");
            this.sendDelegateMessage("onStreamStart");
        }

        // Send the request
        await xhrRequest.asyncSend();

        // We need a separate promise so the caller can wait if we need to continue the request (use multiple requests to get the full response)
        return this.xhrPromise();
    }

    /**
   * @category Delegate callbacks from SvXhrRequest
   * @description Called when the XHR request makes progress
   * @param {SvXhrRequest} request
   */
    onRequestProgress (/*request*/) {
    // For streaming, we need to read the partial response
        this.onXhrRead();
    }

    /**
   * @category Delegate callbacks from SvXhrRequest
   * @description Called when the XHR request completes successfully
   * @param {SvXhrRequest} request
   */
    onRequestSuccess (/*request*/) {
        // Finish reading any remaining lines
        this.readXhrLines();

        if (this.stoppedDueToMaxTokens()) {
            // continue with another request
            this.continueRequest();
            return;
        } else if (this.stopError()) {
            if (!this.error()) {
                // we don't want to overwrite a custom error if it's already set
                this.onError(this.stopError());
            }
            return;
        }

        this.setRequestEndedAtMs(Date.now()); // before onStreamEnd — that is where the info line is built
        this.noteAccepted(); // a response with no visible content was still answered
        this.finalizeStreamContent();
        this.sendDelegateMessage("onStreamEnd");
        this.sendDelegateMessage("onRequestComplete");

        this.setStatus("completed " + this.responseSizeDescription());
        this.xhrPromise().callResolveFunc(this.fullContent());

        console.log(this.logPrefix(), "completed");
    }

    /**
   * @category Delegate callbacks from SvXhrRequest
   * @description Called when the XHR request fails
   * @param {SvXhrRequest} request
   */
    onRequestFailure (request) {
        const xhr = request.xhr();
        console.log(this.logPrefix(), this.description());

        // Try to parse error from response
        const responseText = request.responseText();
        if (responseText && responseText !== "[Binary blob data]" && responseText !== "[Binary array buffer]") {
            try {
                const json = JSON.parse(responseText);
                if (json.error) {
                    let msg = null;
                    // Prefer json.message if it exists (more detailed error message)
                    if (Type.isString(json.message)) {
                        msg = json.message;
                    } else if (Type.isString(json.error)) {
                        msg = json.error;
                    } else if (Type.isString(json.error.message)) {
                        msg = json.error.message;
                    } else {
                        msg = JSON.stringify(json.error, null, 2);
                    }
                    this.onError(new Error(msg));
                    return;
                }
            } catch (e) {
                console.log(this.logPrefix(), "onRequestFailure: error parsing json: " + e);
                // Not JSON, use status code error
            }
        }

        if (this.errorIsTimeout()) {
            return;
        }
        if (request.didTimeout && request.didTimeout()) {
            this.onError(new Error(request.timeoutErrorMessage()));
            return;
        }
        if (xhr && xhr.status === 0) {
            this.onError(new Error("The connection dropped before a reply arrived."));
            return;
        }
        this.onError(new Error("request error code: " + xhr.status));
    }

    errorIsTimeout () {
        const xhrRequest = this.currentXhrRequest();
        if (xhrRequest && xhrRequest.didTimeout && xhrRequest.didTimeout()) {
            return true;
        }
        const error = this.error();
        const message = error && error.message ? error.message : "";
        return /timed?\s*out/i.test(message);
    }

    /**
   * @category XHR
   * @description Returns the continue message
   * @returns {Object}
   */
    continueMessage () {
        return {
            role: "user",
            content: `Your last request was truncated due to the response size limit. 
      Please continue exactly where you left off. 
      I will paste this message at the end of your last message in the conversation so it is critical that you continue exactly where you left off, so do not add any comments about the fact that you are continuing the prior response.
      Such comments would break any structured data, such as JSON, that is being returned.`
        };
    }

    /**
   * @category XHR
   * @description Returns the response message
   * @returns {Object}
   */
    responseMessage () {
        return {
            role: "assistant",
            content: this.fullContent()
        };
    }

    /**
   * @category XHR
   * @description Returns true if the last message is a continue request
   * @returns {boolean}
   */
    lastMessageIsContinueRequest () {
        const messages = this.bodyJson().messages;
        const lastMessage = messages.last();
        // continueMessage is the user request for the ai to continue it's last message
        return lastMessage && lastMessage.content === this.continueMessage().content;
    }

    /**
   * @category XHR
   * @description Retries the request
   */
    retryRequest () {
        this.setError(null);
        this.setFullContent(this.fullContent().substring(0, this.continuationStartIndex()));
        this.setCurrentXhrRequest(null);
        // TODO need to track where coninutation read index was
        this.setReadIndex(0); // this is the read index on the new xhr responseText, not the SvAiRequest fullContent
        this.setStopReason(null);
        this.setStatus("retrying");
        this.setXhrPromise(null);
        this.asyncSendAndStreamResponse();
    }

    /**
   * @category XHR
   * @description Copies the body to the clipboard
   * @returns {SvAiRequest}
   */
    noteUsageJson (json) {
        if (!json) {
            return this;
        }
        const usage = json.usage || json.usageMetadata || null;
        if (usage && typeof usage === "object") {
            this.setUsageJson(usage);
        }
        return this;
    }

    inputByteCount () {
        const body = this.bodyJson();
        if (!body) {
            return 0;
        }
        return JSON.stringify(body).length;
    }

    outputByteCount () {
        return String(this.fullContent() || "").length;
    }

    inputTokenCount () {
        return this.tokenCountFromUsage("in")
            || this.slotTokenCount("usageInputTokenCount")
            || this.estimatedTokenCount(this.inputByteCount());
    }

    outputTokenCount () {
        return this.tokenCountFromUsage("out")
            || this.slotTokenCount("usageOutputTokenCount")
            || this.estimatedTokenCount(this.outputByteCount());
    }

    slotTokenCount (methodName) {
        if (typeof this[methodName] !== "function") {
            return 0;
        }
        return this[methodName]() || 0;
    }

    tokenCountFromUsage (kind) {
        const usage = this.usageJson();
        if (!usage) {
            return 0;
        }
        if (kind === "in") {
            return usage.prompt_tokens || usage.input_tokens || usage.promptTokenCount || 0;
        }
        return usage.completion_tokens || usage.output_tokens || usage.candidatesTokenCount || 0;
    }

    estimatedTokenCount (byteCount) {
        return Math.round((byteCount || 0) / 4);
    }

    elapsedMs () {
        const began = this.requestBeganAtMs();
        if (!began) {
            return 0;
        }
        // Prefer the recorded end. Measuring against Date.now() means the
        // number keeps growing for as long as the request object is alive, so
        // a line rebuilt after the fact would report the wrong duration.
        const ended = this.requestEndedAtMs() || Date.now();
        return Math.max(0, ended - began);
    }

    elapsedSeconds () {
        const ms = this.elapsedMs();
        if (!ms) {
            return 0;
        }
        return Math.max(1, Math.round(ms / 1000));
    }

    /**
   * @description The display form of a slot that declares its own formatting
   * (decimals, prefix, suffix). SvNumberField.visibleValue() does the
   * rounding, so a view never re-invents it and the inspector and any line we
   * compose always agree.
   * @param {String} slotName
   * @returns {String|null}
   * @category Display
   */
    displayStringForSlotNamed (slotName) {
        const slot = this.thisPrototype().slotNamed(slotName);
        const field = slot ? this.existingSubnodeFieldForSlot(slot) : null;
        if (!field) {
            return null;
        }
        const value = field.visibleValue();
        if (Type.isNullOrUndefined(value)) {
            return null;
        }
        return (field.valuePrefix() || "") + value + (field.valuePostfix() || "");
    }

    /**
   * @description e.g. "$0.1234", or null when nothing was reported.
   * @returns {String|null}
   * @category Display
   */
    vendorCostDescription () {
        const cost = this.vendorCostUsd();
        if (!Type.isNumber(cost) || cost <= 0) {
            return null;
        }
        return this.displayStringForSlotNamed("vendorCostUsd");
    }

    /**
   * @description The model this request was sent to, for display.
   * @returns {String|null}
   * @category Display
   */
    chatModelNameOrNull () {
        try {
            const model = this.chatModel ? this.chatModel() : null;
            if (!model) {
                return null;
            }
            return (model.modelName ? model.modelName() : null) || (model.title ? model.title() : null);
        } catch {
            return null; // display only — never let it break a completed turn
        }
    }

    copyBody () {
        this.body().asyncCopyToClipboard();
        return this;
    }

    /**
   * @category XHR
   * @description Copies the messages to the clipboard
   * @returns {SvAiRequest}
   */
    copyMessages () {
        const messages = this.bodyJson().messages;
        const content = JSON.stringify(messages, null, 2);
        content.asyncCopyToClipboard();
        return this;
    }

    /**
   * @category XHR
   * @description Continues the request
   */
    continueRequest () {
        this.logDivider(" continueRequest()");
        const lastBit = this.fullContent().slice(-100);
        console.log(this.logPrefix(), "continuing lastBit: [[[" + lastBit + "]]]");
        // add a continue message to the end of the messages array if needed
        //if (this.lastMessageIsContinueRequest()) {
        const messages = this.bodyJson().messages;
        this.setContinuationStartIndex(this.fullContent().length); // clip back to here if we retry the new request
        if (this.isContinuation()) {
            messages.secondToLast().content += this.fullContent();
        } else {
            messages.push(this.responseMessage());
            messages.push(this.continueMessage());
        }

        // clear request state except fullContent
        this.setCurrentXhrRequest(null);
        this.setReadIndex(0); // this is the read index on the responseText, not the fullContent
        this.setStopReason(null);
        this.setStatus("continuing");


        this.setIsContinuation(true); // so the fullContent isn't cleared
        // send request again to continue where we left off
        this.asyncSendAndStreamResponse();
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

    /**
   * @description Retries the request with a delay
   * @param {number} seconds
   */
    retryWithDelay (seconds) {
        console.log(this.logPrefix(), " retrying in " + seconds + " seconds");
        this.addTimeout(() => {
            this.retryRequest();
        }, seconds * 1000);
    }


    /**
   * @description Called when the error slot is updated
   * @param {Error} e
   */
    onError (e) {
        this.setError(e);
        this.classifyRecovery(e);
        console.error(this.logPrefix(), e.message);
        this.sendDelegateMessage("onRequestError", [this, e]);
        if (this.rejectsOnFinalError() && !e.svIsRetrying && this.xhrPromise()) {
            this.xhrPromise().callRejectFuncIfPending(e); // no retry is coming: the caller awaiting the answer hears it failed
        }
        return this;
    }

    classifyRecovery (e) {
        if (this.isConnectivityError()) {
            this.parkForReconnect(e);
            return;
        }
        // A client timeout already burned the full wait (no first byte, or a
        // reply silent mid-stream, for 4 minutes). Same-model retry would
        // likely wait as long again; failover (if configured) is next.
        if (this.errorIsTimeout()) {
            e.svRetriesExhausted = true;
            return;
        }
        if (this.isRecoverableError()) {
            this.scheduleOutageRetry(e);
        }
    }

    parkForReconnect (e) {
        e.message = "Connection lost — will retry automatically when you're back online";
        e.svIsRetrying = true;
        this._awaitingReconnect = true;
        this.watchOnceForNote("onBrowserOnline");
    }

    scheduleOutageRetry (e) {
        this.setRetryCount(this.retryCount() + 1);
        if (this.retryCount() > this.maxAutoRetries()) {
            e.message = "The AI service appears to be having sustained issues"
                + " (stopped after " + this.maxAutoRetries() + " automatic retries)."
                + " Send a message to try again.";
            e.svRetriesExhausted = true;
            return;
        }
        this.beginRetryCountdown(e);
    }

    beginRetryCountdown (e) {
        const d = this.retryDelaySeconds();
        const f = 2;
        let nd = (d * f).randomBetween(d * f * f);
        nd = Math.min(nd, this.maxRetryDelaySeconds());
        this.retryWithDelay(nd);
        this.setRetryDelaySeconds(nd);
        const ts = SvTimePeriodFormatter.clone().setValueInSeconds(nd).formattedValue();
        e.message = "AI service overloaded — retrying in " + ts
            + " (attempt " + this.retryCount() + " of " + this.maxAutoRetries() + ")";
        e.svIsRetrying = true;
    }

    /**
   * @category Delegate callbacks from SvXhrRequest
   * @description Called when the XHR request encounters an error
   * @param {SvXhrRequest} request
   * @param {Error} error
   */
    onRequestError (request, error) {
        console.error(this.logPrefix(), "onRequestError:", error);
        this.onError(error);
        this.sendDelegateMessage("onStreamEnd");
        this.xhrPromise().callRejectFuncIfPending(error);
    }


    /**
   * @category Delegate callbacks from SvXhrRequest
   * @description Called when the XHR request is aborted
   * @param {SvXhrRequest} request
   */
    onRequestAbort (/*request*/) {
        this.setDidAbort(true);
        this.setStatus("aborted");
        this._awaitingReconnect = false; // an aborted request must not resend on reconnect
        this.sendDelegateMessage("onStreamEnd");
        //this.sendDelegateMessage("onStreamAbort");
        // An abort frequently follows an error that already rejected
        // (e.g. a stream "error" event handler calls abort()) — in that case
        // nobody is awaiting xhrPromise anymore and the rejection below would
        // surface as an UNHANDLED rejection (debugger break / pageerror; seen
        // live when an Anthropic overloaded_error aborted the stream while
        // the retry machinery had already taken over). Mark it handled first:
        // real awaiters, if any, still receive the rejection.
        const p = this.xhrPromise();
        p.catch(() => {}); // no-op: suppress unhandled-rejection when orphaned
        p.callRejectFuncIfPending(new Error("aborted"));
    }

    /**
   * @category Delegate callbacks from SvXhrRequest
   * @description Called when the XHR request completes (success, failure, or abort)
   * @param {SvXhrRequest} request
   */
    onRequestComplete (request) {
    // Clean up the current request reference if it matches
        if (this.currentXhrRequest() === request) {
            this.setCurrentXhrRequest(null);
        }
    }

    /**
   * @category XHR
   * @description Returns the unread response
   * @returns {string}
   */
    unreadResponse () {
        const xhrRequest = this.currentXhrRequest();
        if (!xhrRequest) {
            return "";
        }
        const responseText = xhrRequest.responseText();
        if (!responseText || responseText === "[Binary blob data]" || responseText === "[Binary array buffer]") {
            return "";
        }
        const unread = responseText.substr(this.readIndex());
        return unread;
    }

    /**
   * @category XHR
   * @description Reads the remaining response
   * @returns {string}
   */
    readRemaining () {
        const xhrRequest = this.currentXhrRequest();
        if (!xhrRequest) {
            return undefined;
        }
        const responseText = xhrRequest.responseText();
        if (!responseText || responseText === "[Binary blob data]" || responseText === "[Binary array buffer]") {
            return undefined;
        }

        if (this.readIndex() >= responseText.length) {
            return undefined;
        }

        const newLineIndex = responseText.length;
        const newLine = responseText.substring(this.readIndex(), newLineIndex);
        this.setReadIndex(newLineIndex); // advance the read index
        return newLine;
    }

    /**
   * @category XHR
   * @description Reads the next line from the XHR response
   * @returns {string}
   */
    readNextXhrLine () {
        const xhrRequest = this.currentXhrRequest();
        if (!xhrRequest) {
            return undefined;
        }
        const responseText = xhrRequest.responseText();
        if (!responseText || responseText === "[Binary blob data]" || responseText === "[Binary array buffer]") {
            return undefined;
        }

        const newLineIndex = responseText.indexOf("\n", this.readIndex());

        if (newLineIndex === -1) {
            return undefined; // no new line found
        }

        const newLine = responseText.substring(this.readIndex(), newLineIndex);

        /*
        console.log(this.logPrefix(), "responseText: [" + responseText + "]");
        console.log(this.logPrefix(), "indexes: " + this.readIndex() + " -> " + newLineIndex);
        console.log(this.logPrefix(), "newLine: [" + newLine + "]");
        */
        this.setReadIndex(newLineIndex + 1); // advance the read index

        return newLine;
    }

    /**
   * @category XHR
   * @description Called when the XHR read event is fired
   */
    onXhrRead () {
        this.readXhrLines();
    }

    /**
   * @category XHR
   * @description Reads the lines from the XHR response
   */
    readXhrLines () {
        throw new Error(this.svType() + " readXhrLines not implemented");
    }

    /**
   * @category XHR
   * @description Called when a JSON chunk is streamed
   * @param {Object} json
   */
    onStreamJsonChunk (/*json*/) {
        throw new Error(this.svType() + " onStreamJsonChunk not implemented");
    }

    /**
   * @category Billing
   * @description OUR frame, not the vendor's: the proxy appends
   * `{"type": "uo_billing", "vendorCostUsd": …}` to every event-stream
   * response after settling the request, so the figure covers real usage
   * (cache reads and writes included) rather than the pre-flight estimate.
   * Every vendor's onStreamJsonChunk consults this FIRST — the frame looks
   * the same whichever vendor is behind the proxy, and a handler that only
   * knows its vendor's shapes would otherwise warn and drop it (which is
   * how Groq, DeepSeek and xAI turns showed no cost, 2026-09-04).
   * @param {Object} json - a streamed chunk
   * @returns {Boolean} true when the chunk was the billing frame and is consumed
   */
    consumesBillingChunk (json) {
        if (!json || json.type !== "uo_billing") {
            return false;
        }
        if (Type.isNumber(json.vendorCostUsd)) {
            this.setVendorCostUsd(json.vendorCostUsd);
        }
        return true;
    }

    /**
   * @category XHR
   * @description Returns true if the request is active
   * @returns {boolean}
   */
    isActive () {
        const xhrRequest = this.currentXhrRequest();
        return xhrRequest ? xhrRequest.isActive() : false;
    }

    /**
   * @category XHR
   * @description Aborts the request
   * @returns {SvAiRequest}
   */
    abort () {
        const xhrRequest = this.currentXhrRequest();
        if (xhrRequest) {
            xhrRequest.abort();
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

    /**
   * @category XHR
   * @description Called when new content is received
   * @param {string} newContent
   */
    onNewContent (newContent) {
        const incoming = this.pendingControlToken() + String(newContent || "");
        const split = this.splitControlTokenHoldback(incoming);
        this.setPendingControlToken(split.pending);
        if (split.visible) {
            this.noteAccepted();
            this.setFullContent(String(this.fullContent() || "") + split.visible);
            this.sendDelegateMessage("onStreamData", [this, split.visible]);
        }
    }

    /**
     * @description Tells the delegate, once per send, that the provider
     * accepted this body: its answer began (or completed empty). The
     * earliest point that means the provider read the whole request — so a
     * prefix cache holds it — without trusting an HTTP status a proxy may
     * send before the provider has seen the body.
     * @returns {SvAiRequest}
     * @category XHR
     */
    noteAccepted () {
        if (!this.wasAccepted()) {
            this.setWasAccepted(true);
            this.sendDelegateMessage("onRequestAccepted");
        }
        return this;
    }

    withoutModelControlTokens (text) {
        return String(text).replace(/<\|[a-zA-Z0-9_.-]+\|>/g, "");
    }

    splitControlTokenHoldback (text) {
        const withoutComplete = this.withoutModelControlTokens(text);
        const match = withoutComplete.match(/<\|[a-zA-Z0-9_.-]*\|?$/);
        if (!match) {
            return { visible: withoutComplete, pending: "" };
        }
        return {
            visible: withoutComplete.slice(0, -match[0].length),
            pending: match[0]
        };
    }

    finalizeStreamContent () {
        this.setPendingControlToken("");
        this.setFullContent(this.withoutModelControlTokens(this.fullContent() || ""));
        return this;
    }

    // --- stopping ---

    /**
   * @category Stopping
   * @description Returns the ok stop reasons
   * @returns {Array}
   */
    okStopReasons () {
        return [null];
    }

    /**
   * @category Stopping
   * @description Returns true if the stop reason is an error
   * @returns {boolean}
   */
    hasStopError () {
        return !this.okStopReasons().includes(this.stopReason());
    }

    /**
   * @category Stopping
   * @description Returns the stop error
   * @returns {Error}
   */
    stopError () {
        if (this.hasStopError()) {
            return new Error(this.stopReasonDescription());
        }
        return null;
    }

    /**
   * @category Stopping
   * @description Returns the stop reason dictionary
   * @returns {Object}
   */
    stopReasonDict () {
        return new Error(this.svType() + " stopReasonDict not implemented");
    }

    /**
   * @category Stopping
   * @description Returns the stop reason description
   * @returns {string}
   */
    stopReasonDescription () {
        const reason = this.stopReason();
        const dict = this.stopReasonDict();
        // Never return undefined: an unknown/undocumented reason (e.g. a new
        // provider finishReason not yet in stopReasonDict) would otherwise make
        // stopError() build `new Error(undefined)` — an empty-message error that
        // surfaces as a blank "Something Went Wrong" panel. Fall back to the raw
        // reason, then a generic label.
        return dict[reason] || reason || "unknown stop reason";
    }

    /**
   * @category Stopping
   * @description Returns true if the request was stopped due to max tokens
   * @returns {boolean}
   */
    stoppedDueToMaxTokens () {
        throw new Error(this.svType() + " stoppedDueToMaxTokens not implemented");
    }

    /**
   * @category Stopping
   * @description Provider-specific stop reasons which mean "try again" —
   * capacity, overload, and transient parse failures. Empty in the base class
   * on purpose: these names come from provider payloads, so each subclass
   * declares its own. (This previously defaulted to Anthropic's
   * "overloaded_error", which meant every non-Anthropic provider inherited a
   * name it can never emit and therefore never retried anything.)
   * @returns {Set}
   */
    retriableStopReasons () {
        return new Set();
    }

    /**
   * @category Error Handling
   * @description HTTP statuses that mean the service — not our request — is
   * the problem: rate limiting, and server/gateway failures.
   * @returns {Set}
   */
    outageStatusCodes () {
        return new Set([429, 500, 502, 503, 504, 522, 524]);
    }

    /**
   * @category Error Handling
   * @description True when the failure looks like a service outage rather than
   * something wrong with what we sent: a retriable provider stop reason, or an
   * outage-class HTTP status. Callers use this both for auto-retry and to
   * decide whether switching to a failover model could help.
   * @returns {boolean}
   */
    isOutageError () {
        if (this.errorIsTimeout()) {
            return true;
        }
        const e = this.error();
        if (e && this.retriableStopReasons().has(e.name)) {
            return true;
        }
        const xhrRequest = this.currentXhrRequest();
        if (xhrRequest && this.outageStatusCodes().has(xhrRequest.statusCode())) {
            return true;
        }
        return false;
    }

    /**
   * @category Error Handling
   * @description True when the failure is OUR fault — a malformed request, an
   * invalid tool definition, an over-long context, a rejected credential. A
   * second attempt fails identically and a different model hides the bug
   * rather than fixing it, so these must never retry and never fail over.
   * 408 (timeout) and 429 (rate limit) are 4xx but are NOT ours.
   * @returns {boolean}
   */
    isOurRequestError () {
        const xhrRequest = this.currentXhrRequest();
        if (!xhrRequest) {
            return false;
        }
        const code = xhrRequest.statusCode();
        if (code === 408 || code === 429) {
            return false;
        }
        return code >= 400 && code < 500;
    }

    /**
   * @category Stopping
   * @description Returns true if the error is recoverable
   * @returns {boolean}
   */
    isRecoverableError () {
        if (this.isOurRequestError()) {
            return false; // never retry what a retry cannot fix
        }
        return this.isOutageError();
    }

    /**
   * @category Error Handling
   * @description True when the failure is connectivity: we are offline.
   * Conservative on purpose — a status-0 failure while the browser reports
   * online keeps its normal (recoverable/terminal) classification; only a
   * confirmed-offline state routes to the wait-for-reconnect path.
   * @returns {boolean}
   */
    isConnectivityError () {
        return !SvPlatform.isOnline();
    }

    /**
   * @category Error Handling
   * @description Connectivity restored (browser online event, observed once
   * when a request parked awaiting reconnect): retry immediately. Guarded —
   * a request that settled some other way meanwhile (aborted, recovered by
   * the user) must not resend.
   */
    onBrowserOnline (/*aNote*/) {
        if (!this._awaitingReconnect) {
            return;
        }
        this._awaitingReconnect = false;
        console.log(this.logPrefix(), "connectivity restored — retrying request");
        this.retryRequest();
    }

    /**
     * @description The messages this sends its delegate (sendDelegateMessage
     * warns on one the protocol does not declare).
     * @returns {Protocol}
     * @category Delegation
     */
    delegateProtocol () {
        return SvAiRequestDelegateProtocol;
    }

}).initThisClass();
