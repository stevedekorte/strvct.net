"use strict";

/**
 * @module library.services.Gemini
 */

/**
 * @class SvGeminiService
 * @extends SvAiService
 * @classdesc SvGeminiService manages classes related to the Google Gemini and Vertex AI APIs.
 *
 */

(class SvGeminiService extends SvAiService {

    /**
   * @static
   * @description Initializes the class by setting it as a singleton.
   * @category Initialization
   */
    static initClass () {
        this.setIsSingleton(true);
    }

    static _serviceInfoJson = {
        "projectId": null,
        "locationId": "us-central1"
    }; // so we can override these at runtime (see the getter and setter methods)

    /**
   * @description Returns the JSON representation of available models.
   * @returns {Array} An array of model objects.
   * @category Model Management
   */
    modelsJson () {
        return [
            {
                // Released 2026-11-12. Rates as reported at launch (press;
                // Google's pricing page to confirm): $1.50/$7.50 per MTok,
                // cache read $0.075 (implicit caching only, no cachedContents).
                // Output pricing covers thinking tokens. Window is 1,048,576;
                // capped here like the other game models.
                "name": "gemini-4-hydrogen",
                "title": "Gemini 4 Hydrogen",
                "inputTokenLimit": 200000,
                "outputTokenLimit": 65536,
                "notes": "The GM's model since 2026-11-15 ($1.50/$7.50 per MTok; cache read $0.075, implicit only). Thinking tokens bill as output."
            },
            {
                // Google's model and pricing pages (retrieved 2026-12-04):
                // stable code gemini-4-neon; $3.00/$15.00 per MTok, cache read
                // $0.15 (implicit caching only), no intro rate or over-200k
                // tier. Output pricing covers thinking tokens. Window is
                // 1,048,576 (input and output together); capped here like the
                // other game models.
                "name": "gemini-4-neon",
                "title": "Gemini 4 Neon",
                "inputTokenLimit": 200000,
                "outputTokenLimit": 65536,
                "notes": "$3/$15 per MTok; cache read $0.15, implicit only. Thinking tokens bill as output. Thinking levels low|medium|high|xhigh."
            },
            {
                // Google's model and pricing pages (retrieved 2026-12-04):
                // stable code gemini-4-carbon; $4.00/$20.00 per MTok, cache
                // read $0.20 (implicit caching only). Takes images. Output
                // pricing covers thinking tokens. Window is 1,048,576; capped
                // here like the other game models.
                "name": "gemini-4-carbon",
                "title": "Gemini 4 Carbon",
                "inputTokenLimit": 200000,
                "outputTokenLimit": 65536,
                "notes": "$4/$20 per MTok; cache read $0.20, implicit only. Thinking tokens bill as output. Thinking levels low|medium|high. Where gemini-4-argon requests route from 2026-12-15."
            },
            {
                // Rates at https://ai.google.dev/gemini-api/docs/pricing#gemini-4-argon
                // (retrieved 2026-10-16): $2.00/$10.00 per MTok intro through
                // 2026-11-30 (then $4.00/$20.00); cache read $0.10 (implicit
                // caching only). Output pricing covers thinking tokens. Window
                // is 1,048,576; capped here like the other game models
                // (compaction pressure + per-turn input cost bound).
                "name": "gemini-4-argon",
                "title": "Gemini 4 Argon",
                "inputTokenLimit": 200000,
                "outputTokenLimit": 65536,
                "notes": "DEPRECATED by Google: from 2026-12-15 requests route to gemini-4-carbon; use that. $4/$20 per MTok since 2026-12-01; cache read $0.20, implicit only. Kept so conversations saved with it still resolve."
            },
            {
                // Rates at https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash
                // (retrieved 2026-09-03): $0.75/$3.75 per MTok intro through
                // 2026-12-31 (then $1.50/$7.50); cache read $0.075. Output
                // pricing covers thinking tokens. Window is 1,048,576; the
                // lower cap here is a deliberate game choice (compaction
                // pressure + per-turn input cost bound), matching the
                // Anthropic game-default entry.
                "name": "gemini-3.8-flash",
                "title": "Gemini 3.8 Flash",
                "inputTokenLimit": 200000,
                "outputTokenLimit": 65536,
                "notes": "AI players' former model ($0.75/$3.75 per MTok intro through 2026-12-31, then $1.50/$7.50; cache read $0.075). Thinking tokens bill as output. thinking_level low|medium|high (no token budgets)."
            },
            {
                // GA 2026-07-21 (blog.google Gemini 3.6 Flash announcement).
                // Token limits not stated in the announcement; family values.
                "name": "gemini-3.6-flash",
                "title": "Gemini 3.6 Flash",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                // GA 2026-07-21 (same announcement; 350 output tokens/s).
                "name": "gemini-3.5-flash-lite",
                "title": "Gemini 3.5 Flash-Lite",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                "name": "gemini-3.5-flash",
                "title": "Gemini 3.5 Flash",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                "name": "gemini-3.1-pro-preview",
                "title": "Gemini 3.1 Pro Preview",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                "name": "gemini-3.1-flash-image-preview",
                "title": "Gemini 3.1 Flash Image Preview",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                "name": "gemini-3.1-flash-lite-preview",
                "title": "Gemini 3.1 Flash-Lite Preview",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                "name": "gemini-3-flash-preview",
                "title": "Gemini 3.0 Flash Preview",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            }

            /*
            {
                "name": "gemini-2.5-pro",
                "title": "Gemini 2.5 Pro",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            },
            {
                "name": "gemini-2.5-flash-lite",
                "title": "Gemini 2.5 Flash",
                "inputTokenLimit": 1048576,
                "outputTokenLimit": 65536
            }
            */

        ];
    }

    serviceInfo () {
        return this.thisClass()._serviceInfoJson;
    }

    /**
   * @description Initializes the prototype slots for the class.
   * @category Initialization
   */
    initPrototypeSlots () {
        /**
         * @member {Boolean} systemInstructionIsRefused - Gemini answered 400 to a
         * large system_instruction this run, so system messages open the
         * contents instead (see largeSystemInstructionChars). Not stored: a
         * new run tries system_instruction again.
         * @category Request Preparation
         */
        {
            const slot = this.newSlot("systemInstructionIsRefused", false);
            slot.setSlotType("Boolean");
        }

        /**
     * @member {String} projectId
     * @category Configuration
     */
        {
            const slot = this.newSlot("projectId", null);
            slot.setAllowsNullValue(true);
            slot.setSlotType("String");
            slot.setShouldStoreSlot(true);
        }

        /**
     * @member {String} locationId
     * @category Configuration
     */
        {
            const slot = this.newSlot("locationId", null);
            slot.setAllowsNullValue(true);
            slot.setSlotType("String");
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("textToVideo", null);
            slot.setFinalInitProto(SvGeminiVideoPrompts);
            slot.setIsSubnodeField(true);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("imageEditing", null);
            slot.setFinalInitProto(SvGeminiImageEditors);
            slot.setIsSubnodeField(true);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("imageUpscaling", null);
            slot.setFinalInitProto(SvGeminiImageUpscalings);
            slot.setIsSubnodeField(true);
            slot.setShouldStoreSlot(true);
        }

    }

    /*
  requestOptions () {
    const options = super.requestOptions();
  }
  */

    /*
  endPointUrlFormat () {
    return "https://{location id}-aiplatform.googleapis.com/v1/projects/{project id}/locations/{location id}/publishers/google/models/{model id}:{generate response method}";
  }
  */

    /**
   * @description Returns the endpoint URL format.
   * @returns {string} The endpoint URL format.
   * @category API Communication
   */
    endPointUrlFormat () {
        return "https://generativelanguage.googleapis.com/v1beta/models/{model id}:{generate response method}?key={api key}";
    }

    /**
     * @description The streaming chat endpoint for a model, with the API key
     * when it is a real Gemini key (proxy auth sends none). Gemini names the
     * model in the URL, not the body, so this decides which model answers:
     * until 2026-11-01 it always named the service's first model (Gemini 4
     * Argon), whatever model the request was made for — every Gemini chat
     * request, test runs' "Flash" GMs included, ran on Argon.
     * @param {String} [modelName] - the request's model; the service's default when omitted
     * @returns {Promise<String>}
     * @category API Communication
     */
    async getChatEndpointWithKey (modelName = this.defaultChatModel().modelName()) {
        let url = this.endPointUrlFormat();
        url = url.replaceAll("{model id}", modelName);
        url = url.replaceAll("{generate response method}", "streamGenerateContent");

        // Only include API key in URL if it's an actual Gemini API key (not a Firebase token)
        const apiKey = await this.apiKeyOrUserAuthToken();
        if (apiKey && !apiKey.startsWith("eyJ")) {
            // Real API keys don't start with eyJ (which is the start of a JWT)
            url = url.replaceAll("{api key}", apiKey);
        } else {
            // Remove the key parameter entirely when using proxy auth
            // First remove the entire key parameter including the ? or &
            if (url.includes("?key={api key}")) {
                url = url.replace("?key={api key}", "");
            } else if (url.includes("&key={api key}")) {
                url = url.replace("&key={api key}", "");
            }
        }

        return this.thisClass().withSseAlt(url);
    }

    /**
     * @description Asks Gemini for a server-sent-event stream (`alt=sse`:
     * `data: {…}` lines) instead of its default streamed JSON array. Two
     * reasons: the proxy can only append its settled-cost frame to an event
     * stream (appending to a JSON array would corrupt it), and every other
     * vendor here already streams SSE, so the request reader is one shape.
     * @param {String} url
     * @returns {String}
     * @category API Communication
     */
    static withSseAlt (url) {
        if (url.includes("alt=sse")) {
            return url;
        }
        return url + (url.includes("?") ? "&" : "?") + "alt=sse";
    }

    /**
   * @description Returns the chat endpoint URL (without API key for display).
   * @category API Communication
   */
    chatEndpoint () {
    // Return URL without API key for display purposes
        let url = this.endPointUrlFormat();
        url = url.replaceAll("{model id}", this.defaultChatModel().modelName());
        url = url.replaceAll("{generate response method}", "streamGenerateContent");
        url = url.replaceAll("{api key}", "[API_KEY]");
        return this.thisClass().withSseAlt(url);
    }

    // --- speech (see SvGeminiTtsRequest) ---

    /**
     * @description The text-to-speech models, best-first for narration. Flash
     * is the expressive one; Flash-Lite is cheaper and faster, with less range.
     * @returns {string[]}
     * @category Speech
     */
    static speechModelIds () {
        return ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"];
    }

    static defaultSpeechModelId () {
        return this.speechModelIds().first();
    }

    /**
     * @description The voices this app offers, as the API names them in
     * speech_config: the 30 studio voices plus the library voices chosen for
     * the app. Every voice works with every model and takes the same style.
     * @returns {string[]}
     * @category Speech
     */
    static speechVoiceNames () {
        return this.speechStudioVoiceNames().concat(this.speechLibraryVoiceIds());
    }

    /**
     * @description The 30 studio voices (2026-09), named as the API spells them.
     * @returns {string[]}
     * @category Speech
     */
    static speechStudioVoiceNames () {
        return [
            "Achernar", "Achird", "Algenib", "Algieba", "Alnilam", "Aoede", "Autonoe", "Callirrhoe",
            "Charon", "Despina", "Enceladus", "Erinome", "Fenrir", "Gacrux", "Iapetus", "Kore",
            "Laomedeia", "Leda", "Orus", "Puck", "Pulcherrima", "Rasalgethi", "Sadachbia", "Sadaltager",
            "Schedar", "Sulafat", "Umbriel", "Vindemiatrix", "Zephyr", "Zubenelgenubi"
        ];
    }

    /**
     * @description The extended-library voices offered here, by id. The
     * library (GET /v1beta/voices) holds ~2,000 voices across accents and
     * personas; add an id when one is chosen by ear. en-gb-tutor-9 is a
     * Winchester English male voice (2026-09-28).
     * @returns {string[]}
     * @category Speech
     */
    static speechLibraryVoiceIds () {
        return ["en-gb-tutor-9"];
    }

    /**
     * @description The API's spelling of a voice name or library id, matched
     * case-insensitively, or null when no offered voice has that name.
     * @param {string} aName
     * @returns {string|null}
     * @category Speech
     */
    static speechVoiceNamed (aName) {
        const lower = String(aName).toLowerCase();
        return this.speechVoiceNames().find(name => name.toLowerCase() === lower) || null;
    }

    /**
     * @description The endpoint speech requests post to (the Interactions API;
     * the model is named in the body, not the URL).
     * @returns {string}
     * @category Speech
     */
    static speechUrl () {
        return "https://generativelanguage.googleapis.com/v1beta/interactions";
    }

    /**
   * @description Performs final initialization steps.
   * @category Initialization
   */
    finalInit () {
        super.finalInit();
        this.setTitle(this.svType().before("Service"));

        this.setUserRoleName("user");
        this.setAssistantRoleName("model");
        this.setSystemRoleName("system");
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
   * @description Sets up the service from the provided information.
   * @category Configuration
   */
    setupFromInfo () {
        super.setupFromInfo();

        const info = this.serviceInfo();

        if (info.locationId) {
            this.setLocationId(info.locationId);
        }

        if (info.projectId) {
            this.setProjectId(info.projectId);
        }

        // Note: setupChatEndpoint is now async, will be called in prepareToSendRequest
    }

    /*
        curl https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=$GEMINI_API_KEY \
        -H 'Content-Type: application/json' \
        -X POST \
        -d '{
            "contents": [
            {
                "parts": [
                {
                    "text": "Explain how AI works"
                }
                ]
            }
            ],
            "generationConfig": {
            "stopSequences": [
                "Title"
            ],
            "temperature": 1.0,
            "maxOutputTokens": 800,
            "topP": 0.8,
            "topK": 10
            }
        }'
  */

    /**
   * @description Prepares the request before sending it.
   * @param {Object} aRequest - The request object to prepare.
   * @category API Communication
   */
    /**
     * @description Moves the conversation's system message into the Gemini
     * body. Its stable part — up to the message's `stablePrefixLength`
     * (SvAiMessage.markStablePrefix), or all of it — goes in
     * `system_instruction`; the part after it and the kickoff line open the
     * contents. Gemini's implicit cache checkpoints system_instruction on its
     * own, so later edits to the history keep the prompt cached. Laid out as
     * the opening user turn, any edit anywhere cost the whole cache: a
     * world's conventions filling the tail, or an old tool result replaced
     * (probes, 2026-11-01). Once Gemini has refused a system_instruction
     * (systemInstructionIsRefused), the whole message opens the contents.
     * @param {Object} geminiBody
     * @param {Object} firstMessage - the system message, rewritten in place to a user turn
     * @category Request Preparation
     */
    placeSystemMessage (geminiBody, firstMessage) {
        const text = firstMessage.content;
        firstMessage.role = this.userRoleName();
        if (this.systemInstructionIsRefused()) {
            firstMessage.content = this.withKickoffLine(text);
            return this;
        }
        const at = Type.isNumber(firstMessage.stablePrefixLength) ? firstMessage.stablePrefixLength : text.length;
        geminiBody.system_instruction = { parts: [{ text: text.slice(0, at) }] };
        firstMessage.content = this.withKickoffLine(text.slice(at).trim());
        return this;
    }

    /**
     * @description The text, then the line that has the model begin.
     * @param {String} text - may be empty
     * @returns {String}
     * @category Request Preparation
     */
    withKickoffLine (text) {
        const kickoff = "Please begin the conversation now.";
        return text.length > 0 ? text + "\n\n" + kickoff : kickoff;
    }

    /**
     * @description The system_instruction size above which a 400 is read as
     * Gemini refusing its length. On 2026-09-14 Gemini answered 400
     * INVALID_ARGUMENT to any system_instruction over roughly 350–375k chars
     * and took the same text as the first user turn; by 2026-11-01 it
     * accepted 500k on gemini-3.8-flash and gemini-4-argon alike.
     * SvGeminiRequest.classifyRecovery resends such a request laid out the
     * old way.
     * @returns {Number} characters
     * @category Request Preparation
     */
    largeSystemInstructionChars () {
        return 300000;
    }

    /**
   * @description False: contentsForMessages folds a trailing ephemeral user
   * message onto the preceding user turn's parts array, so no model-role
   * "<no-op></no-op>" spacer is needed between a stored user message and an
   * ephemeral trailer. It used to return true, and that ephemeral "<no-op>"
   * became the last model turn in every request — where Gemini 4's implicit
   * cache places its conversation checkpoint. On the next request the real
   * model reply replaced "<no-op>", busting the history cache on every turn
   * except the rare ones where the model itself replied "<no-op></no-op>"
   * (prod ledger + live Hydrogen probe, 2026-12-04).
   * @returns {Boolean}
   * @category Request Handling
   */
    requiresAlternatingRoles () {
        return false;
    }

    /**
     * @description Converts one message's content (string or vision parts array)
     * into a fresh Gemini parts array. Copying array content ensures merging a
     * trailing ephemeral user message never mutates a stored message's array.
     * @param {Object} message
     * @returns {Array<Object>}
     * @category Request Preparation
     */
    partsForMessage (message) {
        if (Array.isArray(message.content)) {
            return message.content.slice();
        }
        return [{ text: message.content }];
    }

    /**
     * @description Maps conversation messages into Gemini's `contents` array.
     * A trailing ephemeral user message (e.g. a standing view) after a user
     * turn is appended as extra parts on that turn instead of starting a
     * consecutive user turn or inserting a synthetic model spacer, keeping
     * Gemini's implicit cache checkpoint on the last real model turn.
     * @param {Array<Object>} messages
     * @returns {Array<Object>}
     * @category Request Preparation
     */
    contentsForMessages (messages) {
        const contents = [];
        messages.forEach((message) => {
            const role = message.role.toLowerCase();
            assert([this.assistantRoleName(), this.userRoleName()].includes(role), "Invalid message role: " + message.role);
            const parts = this.partsForMessage(message);
            const previous = contents.length ? contents[contents.length - 1] : null;
            if (message.isEphemeral === true && role === this.userRoleName() && previous && previous.role === role) {
                previous.parts.push(...parts);
                return;
            }
            contents.push({
                role: role,
                parts: parts
            });
        });
        return contents;
    }

    /**
     * @description Text and an image as Gemini parts (passed through as-is by prepareToSendRequest).
     * @param {String} text
     * @param {String} mimeType
     * @param {String} base64
     * @returns {Array<Object>}
     * @category Vision
     */
    visionUserContent (text, mimeType, base64) {
        return [{ text: text }, { inline_data: { mime_type: mimeType, data: base64 } }];
    }

    prepareToSendRequest (aRequest) {
    // Chat endpoint is now built dynamically in getChatEndpointWithKey()


        const bodyJson = aRequest.bodyJson();
        if (!Array.isArray(bodyJson.messages) && Array.isArray(bodyJson.contents)) {
            return this; // already in Gemini shape — a second prepare must be a no-op, not a crash
        }
        const geminiBody = {};

        // DANGEROUS_CONTENT covers violence — essential for a tabletop RPG with
        // combat. It was previously omitted, so violent narration fell back to
        // Gemini's stricter default threshold (a suspected cause of abnormal
        // finishes). CIVIC_INTEGRITY added for completeness. If violence still
        // trips DANGEROUS_CONTENT at BLOCK_ONLY_HIGH, drop it to BLOCK_NONE.
        geminiBody.safety_settings = [
            { "category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_ONLY_HIGH" },
            { "category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_ONLY_HIGH" },
            { "category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_ONLY_HIGH" },
            { "category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_ONLY_HIGH" },
            { "category": "HARM_CATEGORY_CIVIC_INTEGRITY", "threshold": "BLOCK_ONLY_HIGH" }
        ];

        // No generation_config: sampling (temperature, topP, topK) has been
        // fixed at Google's defaults since Gemini 3.6 Flash, and upcoming
        // models reject requests that set it (Google notice, 2026-10-07). No
        // thinking setting either: the model's default thinking level, and
        // thinking_budget is rejected outright.

        let messages = bodyJson.messages;

        // remove initial system message and place it in the request json


        if (messages.length > 0) {
            const firstMessage = messages.first();
            if (firstMessage.role === this.systemRoleName()) {
                this.placeSystemMessage(geminiBody, firstMessage);
            }
        }

        //assert(geminiBody.system_instruction, "System instruction is required");

        // `parts` is a repeated field: ALWAYS an array. Gemini's JSON parser
        // used to accept a bare {text} object here and stopped on 2026-09-14
        // ("Request contains an invalid argument", 400) — every new session on
        // dev and prod failed until partsForMessage wrapped strings in an array.
        geminiBody.contents = this.contentsForMessages(messages);


        // remove messages with empy content
        messages = messages.filter((message) => { return message.content.length > 0; });

        //console.log("geminiBody", JSON.stringify(geminiBody, null, 2));

        aRequest.setBodyJson(geminiBody);
    }

}.initThisClass());
