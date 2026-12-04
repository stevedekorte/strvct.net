"use strict";

/**
 * @module library.services.AiServiceKit
 */

/**
 * @class SvAiService
 * @extends SvSummaryNode
 * @classdesc A SvSummaryNode that holds the API key and subnodes related to the service.
 *;
 */
(class SvAiService extends SvSummaryNode {

    /**
   * @description Returns an array of model information.
   * @returns {Array} An array of model information.
   * @category Models
   */
    modelsJson () {
        return [];
    }

    /**
   * @description Initializes the prototype slots for the SvAiService.
   * @category Initialization
   */
    initPrototypeSlots () {

        /**
     * @member {Object} serviceInfo - Information about the service.
     * @category Service Information
     */
        {
            const slot = this.newSlot("serviceInfo", null);
            slot.setLabel("info");
            slot.setShouldStoreSlot(false);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("JSON Object");
            slot.setIsSubnodeField(false);
        }

        /**
     * @member {string} chatEndpoint - The URL endpoint for chat.
     * @category Configuration
     */
        {
            const slot = this.newSlot("chatEndpoint", null);
            slot.setLabel("Chat Endpoint URL");
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(false);
        }

        /**
     * @member {string} apiKey - The API key for the service.
     * @category Authentication
     */
        {
            const slot = this.newSlot("apiKey", "");
            slot.setLabel("API Key");
            slot.setShouldStoreSlot(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("String");
            slot.setIsSubnodeField(false);
        }

        /**
     * @member {string} systemRoleName - The name of the system role.
     * @category Roles
     */
        {
            const slot = this.newSlot("systemRoleName", "system");
            slot.setAllowsNullValue(true);
            slot.setSlotType("String");
        }

        /**
     * @member {string} assistantRoleName - The name of the assistant role.
     * @category Roles
     */
        {
            const slot = this.newSlot("assistantRoleName", "assistant");
            slot.setSlotType("String");
        }

        /**
     * @member {string} userRoleName - The name of the user role.
     * @category Roles
     */
        {
            const slot = this.newSlot("userRoleName", "user");
            slot.setSlotType("String");
        }

        /**
     * @member {SvAiChatModels} models - The AI chat models.
     * @category Models
     */
        {
            const slot = this.newSlot("models", null);
            slot.setFinalInitProto(SvAiChatModels);
            slot.setShouldStoreSlot(true);
            slot.setIsSubnode(true);
        }

        /**
     * @member {SvAiConversations} conversations - The AI conversations.
     * @category Conversations
     */
        {
            const slot = this.newSlot("conversations", null);
            slot.setFinalInitProto(SvAiConversations);
            slot.setShouldStoreSlot(true);
            slot.setIsSubnode(true);
        }

    }

    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
    }

    /**
   * @description Performs final initialization of the SvAiService.
   * @category Initialization
   */
    finalInit () {
        super.finalInit();
        this.setTitle("AI Service");
        this.setSubtitle("ai services");
        this.setModelsJson(this.modelsJson());
        //this.fetchAndSetupInfo();
        this.setupFromInfo();
    }

    /**
   * @description Returns the default chat model.
   * @returns {SvAiChatModel} The default chat model.
   * @category Models
   */
    defaultChatModel () {
        return this.models().subnodes().first();
    }

    /**
   * @description Returns the default assistant chat model.
   * @returns {SvAiChatModel} The default assistant chat model.
   * @category Models
   */
    assistantChatModel () {
        return this.defaultChatModel();
    }

    /**
   * @description Validates the API key.
   * @param {string} s - The API key to validate.
   * @returns {boolean} True if the API key is valid, false otherwise.
   * @category Authentication
   */
    validateKey (s) {
        return s.startsWith("sk-");
    }

    /**
   * @description Checks if the API key is set and valid.
   * @returns {boolean} True if the API key is set and valid, false otherwise.
   * @category Authentication
   */
    async asyncHasApiKey () {
        const token = await this.apiKeyOrUserAuthToken();
        return token && token.length > 0;
    }

    /**
   * @description Returns the name of the default chat model.
   * @returns {string} The name of the default chat model.
   * @category Models
   */
    defaultChatModelName () {
        return this.defaultChatModel().modelName();
    }

    /**
   * @description Returns the service-specific role name for a given role.
   * @param {string} role - The role to get the service-specific name for.
   * @returns {string} The service-specific role name.
   * @throws {Error} If the role is unknown.
   * @category Roles
   */
    serviceRoleNameForRole (role) {
        if (role === "system") {
            return this.systemRoleName();
        }

        if (role === "assistant") {
            return this.assistantRoleName();
        }

        if (role === "user") {
            return this.userRoleName();
        }

        throw new Error("unknown role " + role);
    }

    /**
   * @description Prepares the service to send a request.
   * @param {Object} aRequest - The request to prepare.
   * @returns {SvAiService} The SvAiService instance.
   * @category Request Handling
   */
    prepareToSendRequest (/*aRequest*/) {
        return this;
    }

    /**
   * @description Whether this provider's API rejects consecutive same-role
   * messages (strict user/assistant alternation). Services that merge or
   * alternate (Anthropic, Gemini, DeepSeek) override to true; providers that
   * accept consecutive user messages (OpenAI, xAI, Groq) inherit false.
   * Consulted by spacerDictsBetween to decide whether ephemeral user
   * content (the tail, an anchored block) needs an assistant spacer beside
   * it. The decision
   * lives here, once — not re-derived inside each adapter.
   * @returns {Boolean}
   * @category Request Handling
   */
    requiresAlternatingRoles () {
        return false;
    }

    /**
     * @description The one-line assistant spacer that keeps roles alternating
     * between two user-role messages. Mechanical on purpose — see
     * spacerDictsBetween.
     * @returns {String}
     * @category Request Handling
     */
    ephemeralSpacerContent () {
        return "<no-op></no-op>";
    }

    /**
     * @description Whether an adapter may fold `next` into `previous` (same
     * role) when it merges consecutive turns. Ephemeral dicts may merge with
     * each other but never with a stored neighbour (Plans/Cache-Safe Standing
     * View): folding per-request content into a stored message changes that
     * message's bytes between requests and busts the prompt-cache prefix. An
     * anchored ephemeral block (SvAnchoredEphemeralBlock) merges with nothing,
     * so its bytes stay the same from the request that placed it on.
     * @param {Object} previous - a request message dict
     * @param {Object} next - the request message dict after it
     * @returns {Boolean}
     * @category Request Handling
     */
    canMergeMessageDicts (previous, next) {
        return previous.role === next.role
            && (previous.isEphemeral === true) === (next.isEphemeral === true)
            && previous.isAnchoredEphemeral !== true
            && next.isAnchoredEphemeral !== true;
    }

    /**
     * @description The ephemeral assistant spacer to put between two
     * adjacent user-role dicts, on a provider that requires alternating
     * roles; none otherwise. Decided only by the two dicts, so the bytes up
     * to and including `previous` never depend on anything after `next`.
     *
     * Non-empty by requirement (Anthropic rejects empty content). Mechanical
     * on purpose: the model DID echo a bare prose spacer as its whole reply
     * when a tool result left it nothing to add (Gemini, prod 2026-09-13,
     * twice in one session — the spacer reads as its own previous turn, so it
     * becomes the template for "say nothing"). An echo of <no-op> IS the
     * legal empty reply.
     * @param {Object|null} previous
     * @param {Object|null} next
     * @returns {Array<Object>} zero or one spacer dict
     * @category Request Handling
     */
    spacerDictsBetween (previous, next) {
        const needsSpacer = this.requiresAlternatingRoles() && previous && next
            && this.rendersAsUserTurn(previous) && this.rendersAsUserTurn(next);
        return needsSpacer ? [{ role: this.assistantRoleName(), content: this.ephemeralSpacerContent(), isEphemeral: true }] : [];
    }

    /**
     * @description Whether a request dict goes out as a user turn, for role
     * alternation: by default, when its role is the user role. A provider
     * whose prepare step turns another role into a user turn (Gemini's system
     * message becomes the opening user turn) says so here.
     * @param {Object} dict - a request message dict
     * @returns {Boolean}
     * @category Request Handling
     */
    rendersAsUserTurn (dict) {
        return dict.role === this.userRoleName();
    }

    /**
     * @description Appends never-stored, per-request content (the callId
     * note, a filing reminder — the volatile tail) to a request's
     * message-dict array as a trailing EPHEMERAL user message (Plans/Cache-Safe
     * Standing View). The dicts are marked isEphemeral: true so adapters never
     * merge them into stored history and never place cache markers on them.
     * Multiple appends in one request concatenate into ONE trailing user dict
     * — ephemeral may merge with ephemeral, never with stored, and never with
     * an anchored block (canMergeMessageDicts). On alternating-role
     * providers, a trailing user message gets an ephemeral assistant spacer
     * first so roles stay legal without touching it.
     * @param {Array} messages - The request message dicts (post-filter).
     * @param {String} text - The content to append.
     * @returns {Array} The same array.
     * @category Request Handling
     */
    appendEphemeralUserContent (messages, text) {
        const dict = { role: this.userRoleName(), content: text, isEphemeral: true };
        const last = messages.length ? messages[messages.length - 1] : null;
        if (last && this.canMergeMessageDicts(last, dict)) {
            last.content = last.content + "\n\n" + text;
            return messages;
        }
        messages.push(...this.spacerDictsBetween(last, dict), dict);
        return messages;
    }

    /**
     * @description Inserts an anchored ephemeral block's dict at an index of
     * the request's message dicts (SvAiConversation.placeAnchoredEphemeralBlock),
     * with a spacer on either side where roles would otherwise repeat. The
     * spacer before it depends only on the message it follows, so the bytes
     * through the block are the same in every request that keeps it there.
     * @param {Array} messages - The request message dicts.
     * @param {Number} index - where the block goes
     * @param {Object} dict - SvAnchoredEphemeralBlock.messageDict
     * @returns {Array} The same array.
     * @category Request Handling
     */
    insertAnchoredEphemeralDict (messages, index, dict) {
        const before = index > 0 ? messages[index - 1] : null;
        const after = index < messages.length ? messages[index] : null;
        const run = this.spacerDictsBetween(before, dict).concat([dict], this.spacerDictsBetween(dict, after));
        messages.splice(index, 0, ...run);
        return messages;
    }

    /**
     * @description Where a request stops changing (Plans/GPT Chat Caching):
     * the message dicts a provider with explicit cache breakpoints may mark,
     * newest first. Every stored message is one; so is an anchored block
     * that an earlier request already carried unchanged where it is now
     * (SvAnchoredEphemeralBlock.isSettled). Other ephemeral content — the
     * volatile tail, spacers, a block placed fresh in this request — never
     * is. Providers with automatic prefix caching ignore this.
     * @param {Array} messages - The request message dicts.
     * @returns {Array<Object>} newest first
     * @category Request Handling
     */
    stableCacheBoundaries (messages) {
        return messages.filter(m => this.isStableCacheBoundary(m)).reverse();
    }

    /**
     * @param {Object} dict - a request message dict
     * @returns {Boolean}
     * @category Request Handling
     */
    isStableCacheBoundary (dict) {
        return dict.isEphemeral !== true || (dict.isAnchoredEphemeral === true && dict.isSettledAnchor === true);
    }


    setupFromInfo () {
        const info = this.serviceInfo();

        if (info.apiKey) {
            this.setApiKey(info.apiKey);
        }

        if (info.chatEndpoint) {
            this.setChatEndpoint(info.chatEndpoint);
        }

        if (info.models) {
            this.setModelsJson(info.models);
        }
    }

    /**
   * @description Returns the user auth token for the service.
   * @returns {string} The user auth token.
   * @category Authentication
   */
    userAuthToken () {
        return SvCredentialManager.shared().bearerTokenForService(this.svType());
    }

    /**
   * @description Returns user auth token if available, otherwise returns the API key.
   * @returns {string} The API key or user auth token.
   * @category Authentication
   */

    async apiKeyOrUserAuthToken () {
        const userAuthToken = await SvCredentialManager.shared().bearerTokenForService(this.svType());
        if (userAuthToken) {
            return userAuthToken;
        }
        return this.apiKey();
    }

    /**
   * @description Returns true if the service is using the user auth token.
   * @returns {boolean} True if the service is using the user auth token, false otherwise.
   * @category Authentication
   */
    async isUsingUserAuthToken () {
        const token = await this.apiKeyOrUserAuthToken();
        return this.userAuthToken() !== null && token === this.userAuthToken();
    }

    // --- proxied fetch (for one-off requests outside a conversation) ---

    /**
   * @description The proxy server's url for a vendor url. The proxy holds the
   * vendor key; the client authenticates with fetchHeadersForProxy().
   * @param {string} url - The vendor url.
   * @returns {string} The proxied url.
   * @category Proxy
   */
    proxiedUrl (url) {
        return SvProxyServers.shared().defaultServer().proxyUrlForUrl(url);
    }

    /**
   * @description Fetch headers for a proxied JSON request: content type, and
   * the user's bearer token (or the api key) when there is one.
   * @returns {Promise<Object>} Headers object.
   * @category Proxy
   */
    async fetchHeadersForProxy () {
        const headers = {
            "Content-Type": "application/json"
        };
        const token = await this.apiKeyOrUserAuthToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
        return headers;
    }

    modelNames () {
        return this.models().subnodes().map(model => model.modelName());
    }

    /**
   * @description Sets up the models from JSON data.
   * @param {Array} json - The JSON data containing model information.
   * @returns {SvAiService} The SvAiService instance.
   * @category Models
   */
    setModelsJson (json) {
        this.models().removeAllSubnodes();
        json.forEach(modelInfo => {
            const model = SvAiChatModel.clone().setJson(modelInfo).setService(this);
            this.models().addSubnode(model);
        });
        return this;
    }

    /**
     * @description The content of a user message carrying text and one image,
     * in this service's own shape (each provider spells an image part
     * differently). A service without vision says so.
     * @param {String} text - The instruction or question.
     * @param {String} mimeType - The image's type ("image/png").
     * @param {String} base64 - The image bytes, base64-encoded.
     * @returns {Array<Object>} The message content parts.
     * @category Vision
     */
    visionUserContent (/*text, mimeType, base64*/) {
        throw new Error(this.svType() + " cannot send images");
    }

    /**
   * @description Returns the chat request class for the service.
   * @returns {Function} The chat request class.
   * @throws {Error} If the chat request class is not found.
   * @category Request Handling
   */
    chatRequestClass () {
        const className = this.svType().split("Service")[0] + "Request";
        const requestClass = SvGlobals.globals()[className];
        if (!requestClass) {
            throw new Error("chatRequestClass " + className + " not found");
        }
        return requestClass;
    }

    // ----------- fetching models -------------

}.initThisClass());
