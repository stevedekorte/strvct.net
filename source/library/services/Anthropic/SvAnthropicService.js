"use strict";

/**
 * @module library.services.Anthropic
 */

/**
 * @class SvAnthropicService
 * @extends SvAiService
 * @classdesc A SvSummaryNode that holds the API key and subnodes for the various Anthropic services.
 */

(class SvAnthropicService extends SvAiService {

    /**
   * @static
   * @description Initializes the class as a singleton.
   * @category Initialization
   */
    static initClass () {
        this.setIsSingleton(true);
    }

    /**
   * @description Returns an array of model configurations.
   * @returns {Array<Object>} An array of model configuration objects.
   * @category Configuration
   */
    modelsJson () {
        return [
            {
                "name": "claude-fable-5-1",
                "title": "Claude Fable 5.1",
                "subtitle": "",
                // Deliberately BELOW the model's 1M window: input beyond 200k
                // bills at Anthropic's long-context premium, and this limit is
                // also what the conversation's compaction pressure keys off —
                // 200k keeps sessions out of the premium tier entirely.
                "inputTokenLimit": 200000,
                "notes": "Most capable Anthropic model ($10/$50 per MTok; cache read $1, write $12.50). Thinking is always on — the only thinking param it accepts is {type: adaptive} (with display; 400 on any other config). temperature/top_p/top_k not supported. Safety classifiers can return stop_reason 'refusal'. Requires 30-day data retention at the org level. Supports all five effort levels via output_config.effort.",
                "outputTokenLimit": 128000,
                "effort": "medium", // game choice: latency/cost balance (default would be high)
                "thinkingDisplay": "summarized", // streams its thinking: never silent for long, so a short stall limit
                "supportsTemperature": false,
                "supportsTopP": false
            },
            {
                "name": "claude-sonnet-5",
                "title": "Claude Sonnet 5",
                "subtitle": "",
                // The model's window is 1M and there is no long-context
                // premium (4.6-and-later models bill the full window at
                // standard rates). This lower cap is a deliberate game
                // choice: it is what the conversation's compaction pressure
                // keys off, and it bounds per-turn input cost. Raise it if
                // long sessions start compacting away context you want kept.
                "inputTokenLimit": 200000,
                "notes": "Game default model ($2/$10 per MTok; cache read $0.20, write $2.50). Adaptive-thinking model family: temperature/top_p/top_k are not supported (400 if set). Effort accepts low/medium/high/xhigh/max and defaults to high.",
                "outputTokenLimit": 128000,
                "effort": "medium", // game choice: latency/cost balance (default would be high)
                "thinkingDisplay": "summarized", // streams its thinking: never silent for long, so a short stall limit
                "supportsTemperature": false,
                "supportsTopP": false
            },
            {
                "name": "claude-opus-5-5",
                "title": "Claude Opus 5.5",
                "subtitle": "",
                // 1M window; capped like the other assistant models so
                // compaction pressure and per-turn input cost stay bounded.
                "inputTokenLimit": 200000,
                "notes": "Character and Campaign assistant model ($4/$20 per MTok; cache read $0.20, write $5). Successor to Opus 5. Thinking can't be disabled (thinking:disabled or budget_tokens 400 at every effort) — only {type: adaptive, display} is sent; effort is the only depth control and its API default is medium, so it is set explicitly. Forced tool_choice any/tool returns 400 (tools here ride as text tags, so unaffected). temperature/top_p/top_k not supported. Broader safety classifiers (cyber, bio, reasoning_extraction) can return stop_reason 'refusal'.",
                "outputTokenLimit": 128000,
                "effort": "medium", // explicit: the API default for this model is medium, one below Opus 5's high
                "promptCacheTtl": "1h", // the GM's long prompt: a table often pauses longer than the default five minutes
                "thinkingDisplay": "summarized", // streams its thinking: never silent for long, so a short stall limit
                "supportsTemperature": false,
                "supportsTopP": false
            },
            {
                "name": "claude-opus-5",
                "title": "Claude Opus 5",
                "subtitle": "",
                "inputTokenLimit": 1000000,
                "notes": "Used for simulated players / AI-run party members, kept distinct from the GM model to reduce self-collusion ($5/$25 per MTok; cache read $0.50, write $6.25). Adaptive thinking is on by default; disabling it requires effort high or below. Effort accepts low/medium/high/xhigh/max and defaults to high. temperature/top_p/top_k are not supported. Priority Tier is not supported.",
                "outputTokenLimit": 128000,
                "effort": "medium", // a simulated player does not need the default high
                "thinkingDisplay": "summarized", // streams its thinking: never silent for long, so a short stall limit
                "supportsTemperature": false,
                "supportsTopP": false
            },
            {
                "name": "claude-fable-5",
                "title": "Claude Fable 5",
                "subtitle": "",
                "inputTokenLimit": 1000000,
                "notes": "Most capable Anthropic model ($10/$50 per MTok). Thinking is always on (never send a thinking param). temperature/top_p/top_k not supported. Safety classifiers can return stop_reason 'refusal'. Requires 30-day data retention at the org level.",
                "outputTokenLimit": 128000,
                "supportsTemperature": false,
                "supportsTopP": false
            },
            {
                "name": "claude-opus-4-8",
                "title": "Claude Opus 4.8",
                "subtitle": "",
                "inputTokenLimit": 1000000,
                "notes": "Adaptive-thinking model family: temperature/top_p/top_k are not supported (400 if set).",
                "outputTokenLimit": 128000,
                "supportsTemperature": false,
                "supportsTopP": false
            },
            {
                "name": "claude-opus-4-7",
                "title": "Claude Opus 4.7",
                "subtitle": "",
                "inputTokenLimit": 1000000, // 1M context at standard pricing
                "notes": "Uses a new tokenizer that may use up to 35% more tokens for the same text. Temperature, top_p, top_k are not supported.",
                "outputTokenLimit": 128000,
                "supportsTemperature": false, // 400 error if temperature is set
                "supportsTopP": false // 400 error if top_p is set
            },
            {
                "name": "claude-sonnet-4-6",
                "title": "Claude Sonnet 4.6",
                "subtitle": "",
                "inputTokenLimit": 200000,
                "notes": "",
                "outputTokenLimit": 64000,
                "supportsTemperature": true,
                "supportsTopP": false // Anthropic doesn't allow both temperature and top_p
            },
            {
                "name": "claude-opus-4-5-20251101",
                "title": "Claude 4.5 Opus",
                "subtitle": "",
                "inputTokenLimit": 200000,
                "notes": "",
                "outputTokenLimit": 64000,
                "supportsTemperature": true,
                "supportsTopP": false // Anthropic doesn't allow both temperature and top_p
            },
            {
                "name": "claude-haiku-4-5",
                "title": "Claude Haiku 4.5",
                "subtitle": "",
                "inputTokenLimit": 200000,
                "notes": "",
                "outputTokenLimit": 64000,
                "supportsTemperature": true,
                "supportsTopP": false // Anthropic doesn't allow both temperature and top_p
            }

        ];
    }


    serviceInfo () {
        return {
            "chatEndpoint": "https://api.anthropic.com/v1/messages"
        };
    }

    /**
   * @description Performs final initialization steps.
   * @category Initialization
   */
    finalInit () {
        super.finalInit();
        this.setTitle(this.svType().before("Service"));
        //this.setSystemRoleName("user"); // only replaced in outbound request json // we now move this message into the system property
    }

    /**
   * @description Validates the API key format.
   * @param {string} s - The API key to validate.
   * @returns {boolean} True if the API key is valid, false otherwise.
   * @category Authentication
   */
    validateKey (s) {
        return s.startsWith("sk-");
    }

    /**
   * @description Prepares the request before sending it to the API.
   * @param {Object} aRequest - The request object to prepare.
   * @returns {SvAnthropicService} The service instance.
   * @category Request Handling
   */
    /**
     * @description Two same-role messages' contents as one: strings join with
     * a newline; when either is a list of content blocks (an image), the
     * blocks are kept and the strings become text blocks — joining them as
     * strings turned an image into "[object Object]".
     * @param {String|Array} a
     * @param {String|Array} b
     * @returns {String|Array}
     * @category Request Handling
     */
    mergedContent (a, b) {
        if (!Array.isArray(a) && !Array.isArray(b)) {
            return a + "\n" + b;
        }
        const blocks = (c) => Array.isArray(c) ? c : [{ type: "text", text: c }];
        return blocks(a).concat(blocks(b));
    }

    /**
     * @description Text and an image as Anthropic content blocks.
     * @param {String} text
     * @param {String} mimeType
     * @param {String} base64
     * @returns {Array<Object>}
     * @category Vision
     */
    visionUserContent (text, mimeType, base64) {
        return [{ type: "image", source: { type: "base64", media_type: mimeType, data: base64 } }, { type: "text", text: text }];
    }

    prepareToSendRequest (aRequest) {

        const bodyJson = aRequest.bodyJson();
        let messages = bodyJson.messages;

        // remove initial system message and place it in the request json

        let systemStablePrefixLength = null;
        if (messages.length > 0) {
            const firstMessage = messages.first();
            if (firstMessage.role === this.systemRoleName()) {
                bodyJson.system = firstMessage.content;
                systemStablePrefixLength = Type.isNumber(firstMessage.stablePrefixLength) ? firstMessage.stablePrefixLength : null;
                firstMessage.content = "Please begin the conversation now.";
                //messages.shift();
            }
        }

        bodyJson.reorderKeyFirst("system");

        // remove messages with empy content
        messages = messages.filter((message) => { return message.content.length > 0; });

        // merge messages in order to ensure messages alternate between user and assistant roles

        const newMessages = [];
        let mergedMessageCount = 0;
        messages.forEach((message) => {
            if (message.role === "system") {
                message.role = this.userRoleName(); //  need to do this now that we're using the system property
            }
            // Ephemeral dicts (the tail, filing reminders — see Plans/Cache-Safe
            // Standing View) may merge with each other but NEVER with a stored
            // neighbor, and an anchored block merges with nothing: folding
            // per-request content into a neighbour changes that neighbour's
            // bytes between requests, busting the prompt-cache prefix
            // (SvAiService.canMergeMessageDicts).
            const lastMessage = newMessages.length ? newMessages.last() : null;
            if (lastMessage && this.canMergeMessageDicts(lastMessage, message)) {
                //lastMessage.content += "\n- - - <comment>merged message content</comment> - - -\n"
                lastMessage.content = this.mergedContent(lastMessage.content, message.content);
            } else {
                newMessages.push(message);
            }
            mergedMessageCount += 1;
        });

        this.reorderKeyFirst("system");

        bodyJson.messages = newMessages;
        aRequest.setBodyJson(bodyJson);

        if (mergedMessageCount) {
            //console.log("SvAnthropicService.prepareToSendRequest() merged " + mergedMessageCount + " messages");
        }

        //const tools = this.toolCallSchemasForRequest(aRequest);
        // ok, now let's add the tools property where will with specify the tool call JSON schemas

        /*
        if (tools.length > 0) {
            bodyJson.tools = tools;
        }
        */

        this.applyPromptCaching(bodyJson, aRequest.chatModel ? aRequest.chatModel() : null, systemStablePrefixLength);

        return this;
    }

    /**
   * @description Adds Anthropic prompt-cache breakpoints (cache_control) to
   * the outbound body. Purely structural — derives boundaries from the
   * generic {system, messages} shape, no app/game knowledge:
   *
   *   1. End of the system prompt (large and fixed for the whole session,
   *      so it caches once and reads at ~0.1x thereafter). A system prompt
   *      that marks where its stable part ends (stablePrefixLength, see
   *      SvAiMessage.markStablePrefix) is sent as two blocks, each marked:
   *      conversations that differ only after the boundary (another world's
   *      conventions) read the stable block from one shared cache entry.
   *   2. The NEWEST stable boundary (SvAiService.stableCacheBoundaries):
   *      the last stored message — or an anchored ephemeral block that an
   *      earlier request already carried unchanged, when no stored message
   *      follows it — advanced every request, so each turn writes only the
   *      new tail beyond the longest matched prefix and reads everything
   *      before it from cache. A block placed fresh in this request is never
   *      marked: a write (2x on the 1h TTL) for content that may change on
   *      the next request.
   *   3. The stable boundary ~6 back — lookback insurance: a breakpoint
   *      only searches 20 content blocks backwards for a prior cache entry,
   *      and long tool-heavy turns can exceed that.
   *
   * 3 markers of Anthropic's 4-per-request budget (4 with a split system
   * prompt). Providers with automatic
   * prefix caching (Gemini, OpenAI) need none of this — which is why it
   * lives here and not in the shared AiServiceKit layer. The markers carry
   * the model's promptCacheTtl when it has one ("1h": a write costs 2x input
   * instead of 1.25x, and a pause longer than five minutes no longer pays
   * the whole prefix again).
   * @param {Object} bodyJson
   * @param {SvAiChatModel|null} chatModel
   * @category Request Handling
   */
    applyPromptCaching (bodyJson, chatModel = null, systemStablePrefixLength = null) {
        const marker = this.promptCacheMarker(chatModel);

        if (Type.isString(bodyJson.system) && bodyJson.system.length > 0) {
            bodyJson.system = this.cachedSystemBlocks(bodyJson.system, systemStablePrefixLength, marker);
        }

        const messages = bodyJson.messages;
        if (!Type.isArray(messages) || messages.length === 0) {
            return this;
        }

        const markMessage = (m) => {
            if (Type.isString(m.content)) {
                if (m.content.length === 0) {
                    return; // empty blocks are rejected by the API
                }
                m.content = [{ type: "text", text: m.content, "cache_control": marker }];
            } else if (Type.isArray(m.content) && m.content.length > 0) {
                m.content[m.content.length - 1]["cache_control"] = marker;
            }
        };

        // Markers go on stable boundaries only (Plans/Cache-Safe Standing View):
        // the tail's bytes differ every request, so a cache_control there is a
        // cache WRITE that can never be read back. The newest boundary is
        // exactly the prefix the next request re-sends.
        const boundaries = this.stableCacheBoundaries(messages);
        if (boundaries.length === 0) {
            return this;
        }
        markMessage(boundaries[0]);
        if (boundaries.length > 6) {
            markMessage(boundaries[5]);
        }
        return this;
    }

    /**
   * @description The system prompt as cache-marked text blocks: one, or two
   * when it marks a stable prefix with text on both sides of it.
   * @param {string} system
   * @param {number|null} stablePrefixLength
   * @param {Object} marker - a cache_control value
   * @returns {Array<Object>}
   * @category Request Handling
   */
    cachedSystemBlocks (system, stablePrefixLength, marker) {
        const n = stablePrefixLength;
        if (!Type.isNumber(n) || n <= 0 || n >= system.length) {
            return [{ type: "text", text: system, "cache_control": marker }];
        }
        return [
            { type: "text", text: system.slice(0, n), "cache_control": marker },
            { type: "text", text: system.slice(n), "cache_control": marker }
        ];
    }

    /**
   * @description A cache_control marker for this model: its promptCacheTtl
   * when set, else Anthropic's default (five minutes).
   * @param {SvAiChatModel|null} chatModel
   * @returns {Object}
   * @category Request Handling
   */
    promptCacheMarker (chatModel) {
        const ttl = (chatModel && chatModel.promptCacheTtl) ? chatModel.promptCacheTtl() : null;
        return ttl ? { type: "ephemeral", ttl: ttl } : { type: "ephemeral" };
    }

    /**
   * @description False: the Messages API combines consecutive same-role turns
   * into one, so an ephemeral user trailer can follow a stored user message
   * directly. It used to return true, and appendEphemeralUserContent put an
   * assistant "<no-op></no-op>" spacer between the player's message and the
   * standing-view trailer — which the model reads as its OWN reply: an Opus
   * GM began every answer by apologizing that its "last reply came through
   * empty and left your question hanging" (prod, 2026-10-06).
   * @returns {Boolean}
   * @category Request Handling
   */
    requiresAlternatingRoles () {
        return false;
    }

    /*
    fetchModelsUrl () {
        return "https://api.anthropic.com/v1/models";
    }
    */

    toolCallSchemasForRequest (aRequest) {
        const assistantToolKit = aRequest.conversation().assistantToolKit();
        const toolDefs = assistantToolKit.toolDefinitions();

        const schemas = toolDefs.toolDefinitions().map((toolDef) => {
            return toolDef.asAnthropicToolCallSchema();
        });

        return schemas;
    }


}.initThisClass());
