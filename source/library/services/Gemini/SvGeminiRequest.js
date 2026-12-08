"use strict";

/**
 * @module library.services.Gemini
 */

/**
 * @class SvGeminiRequest
 * @extends SvAiRequest
 * @classdesc Handles requests to the Gemini API.
 *
 * Example CURL request:
 *
 * curl -X POST \
 *     -H "Authorization: Bearer $(gcloud auth print-access-token)" \
 *     -H "Content-Type: application/json; charset=utf-8" \
 *     -d @request.json \
 *     "https://us-central1-aiplatform.googleapis.com/v1/projects/PROJECT_ID/locations/us-central1/publishers/google/models/gemini-1.0-pro:streamGenerateContent?alt=sse"
 *
 * Example request body JSON:
 *
 *   {
 *     "contents": {
 *       "role": "ROLE",
 *       "parts": { "text": "TEXT" }
 *     },
 *     "system_instruction":
 *     {
 *       "parts": [
 *         {
 *           "text": "SYSTEM_INSTRUCTION"
 *         }
 *       ]
 *     },
 *     "safety_settings": {
 *       "category": "SAFETY_CATEGORY",
 *       "threshold": "THRESHOLD"
 *     },
 *     "generation_config": {
 *       "temperature": TEMPERATURE,
 *       "topP": TOP_P,
 *       "topK": TOP_K,
 *       "candidateCount": 1,
 *       "outputTokenLimit": MAX_OUTPUT_TOKENS,
 *       "stopSequences": STOP_SEQUENCES,
 *     }
 *   }
 */
(class SvGeminiRequest extends SvAiRequest {

    initPrototypeSlots () {
    /**
     * @member {SvJsonStreamReader} jsonStreamReader - The JSON stream reader for handling streamed responses.
     * @category Data Processing
     */
        {
            const slot = this.newSlot("jsonStreamReader", null);
            slot.setSlotType("SvJsonStreamReader");

        }

        /**
     * @member {number} usageOutputTokenCount - The count of output tokens used in the request.
     * @category Usage Metrics
     */
        {
            const slot = this.newSlot("usageOutputTokenCount", null);
            slot.setSlotType("Number");
        }
    }

    /**
   * @description Initializes the SvGeminiRequest instance.
   * @category Initialization
   */
    init () {
        super.init();
        this.setIsDebugging(true);

        const reader = SvJsonStreamReader.clone();
        reader.setDelegate(this);
        this.setJsonStreamReader(reader);
    }

    /**
   * @description Returns the API key for the Gemini service.
   * @returns {Promise<string>} The API key.
   * @category Authentication
   */
    async apiKey () {
        return await SvGeminiService.shared().apiKeyOrUserAuthToken();
    }

    /**
   * @description Returns the API URL for the request: the endpoint of the
   * model the request was made for (its chatModel).
   * @returns {Promise<string>} The API URL.
   * @category API Communication
   */
    async getApiUrl () {
        const model = this.chatModel();
        return await SvGeminiService.shared().getChatEndpointWithKey(model ? model.modelName() : undefined);
    }

    /**
   * @description Sets up the request for streaming.
   * @returns {SvGeminiRequest} The current instance.
   * @category Configuration
   */
    setupForStreaming () {
        return this;
    }

    async isUsingUserAuthToken () {
        return await SvGeminiService.shared().isUsingUserAuthToken();
    }

    /**
   * @description Prepares the request options for the API call.
   * @returns {Promise<Object>} The request options.
   * @category Request Preparation
   */
    async requestOptions () {
        const dict = {
            method: "POST",
            headers: {
                "Content-Type": "application/json; charset=utf-8"
                //"Accept-Encoding": "identity"
            },
            body: JSON.stringify(this.bodyJson())
        };

        // Always add Authorization header when we have a token (for proxy auth or direct API)
        const token = await SvGeminiService.shared().apiKeyOrUserAuthToken();
        if (token) {
            // If it's a JWT (starts with eyJ), it's for proxy auth
            // If it's not, it might be a Google Cloud access token
            dict.headers.Authorization = `Bearer ${token}`;
        }

        return dict;
    }

    /**
   * @description Sends the request and streams the response asynchronously.
   * @returns {Promise} A promise that resolves when the streaming is complete.
   * @category Request Handling
   */
    async asyncSendAndStreamResponse () {
        if (!this.isContinuation()) {
            this.jsonStreamReader().beginJsonStream();
        }
        return super.asyncSendAndStreamResponse();
    }

    /**
   * @description Reads the XHR lines and processes them through the JSON stream reader.
   * @category Data Processing
   */
    readXhrLines () {
        try {
            if (this.isSseResponseText(this.currentXhrRequest().responseText())) {
                this.readSseLines();
            } else {
                // A JSON body: Gemini's streamed array when alt=sse was not
                // honored, or an error object (errors are never SSE). The
                // incremental JSON reader handles both as before.
                const newText = this.readRemaining();
                if (newText) {
                    this.jsonStreamReader().onStreamJson(newText);
                }
            }
        } catch (error) {
            console.error(this.svType() + " readXhrLines error:", error);
            this.onError(error);
            // See SvAnthropicRequest.readXhrLines — progress events can fire
            // after an earlier rejection; rejecting a settled promise asserts.
            this.xhrPromise().callRejectFuncIfPending(Error.normalizeError(error));
        }
    }
    /**
   * @description Whether a response body is a server-sent-event stream
   * (`alt=sse`: lines of `data: {…}`) rather than JSON. Decided from the
   * first non-blank characters, so an error body — always JSON — keeps the
   * JSON path.
   * @param {String} responseText
   * @returns {Boolean}
   * @category Data Processing
   */
    isSseResponseText (responseText) {
        const head = (responseText || "").trimStart();
        return head.startsWith("data:") || head.startsWith("event:");
    }

    /**
   * @description Reads the SSE lines received so far: each `data:` line is
   * one JSON chunk (a Gemini response object, or the proxy's billing frame);
   * `event:` lines and blanks separate them and carry nothing.
   * @category Data Processing
   */
    readSseLines () {
        let line = this.readNextXhrLine();
        while (line !== undefined) {
            line = line.trim();
            if (line.startsWith("data:")) {
                this.onStreamJsonChunk(JSON.parse(line.after("data:")));
            } else if (line.length && !line.startsWith("event:")) {
                console.warn(this.svType() + " WARNING: don't know what to do with this line: [" + line + "]");
            }
            line = this.readNextXhrLine();
        }
    }

    /**
   * @description Handles errors from the JSON stream reader.
   * @param {SvJsonStreamReader} reader - The JSON stream reader instance.
   * @param {Error} error - The error that occurred.
   * @category Error Handling
   */
    onJsonStreamReaderError (reader, error) {
        this.setError(error);
        this.abort();
    }

    /**
   * @description Handles the popping of containers from the JSON stream reader.
   * @param {SvJsonStreamReader} reader - The JSON stream reader instance.
   * @param {Object} json - The JSON object that was popped.
   * @category Data Processing
   */
    onJsonStreamReaderPopContainer (reader, json) {
        if (reader.containerStack().length === 2) {
            this.onStreamJsonChunk(json);
        }
    }

    /**
   * @description Processes a chunk of JSON data from the stream.
   * @param {Object} json - The JSON chunk to process.
   * @category Data Processing
   */
    onStreamJsonChunk (json) {
        if (this.consumesBillingChunk(json)) {
            return; // the proxy's settled-cost frame (SvAiRequest)
        }
        const candidates = json.candidates;

        if (candidates) {
            const candidate = candidates[0];
            if (candidate.content && candidate.content.parts) {
                const text = candidate.content.parts[0].text;
                this.onNewContent(text);
            }

            if (candidate.finishReason && candidate.finishReason !== "STOP") {
                this.noteAbnormalFinish(candidate, json);
                this.setStopReason(candidate.finishReason); // was candidates.finishReason (array) → undefined
            }
        }

        if (json.usageMetadata) {
            this.noteUsageJson(json);
            this.setUsageOutputTokenCount(json.usageMetadata.totalTokenCount);
        }
    }

    /**
   * @description Logs why a finish was abnormal, verbatim at the boundary.
   * safetyRatings (per candidate) and promptFeedback (top level, set when the
   * prompt itself is blocked) tell a content block from a malformed output;
   * finishMessage and the candidate's parts say what the model tried to send
   * (for MALFORMED_FUNCTION_CALL, the call Gemini could not parse). The parts
   * are cut to abnormalFinishContentLimit() characters.
   * @param {Object} candidate - the chunk's first candidate
   * @param {Object} json - the whole chunk
   * @category Data Processing
   */
    noteAbnormalFinish (candidate, json) {
        const parts = JSON.stringify((candidate.content && candidate.content.parts) || null);
        console.warn(this.svType() + " abnormal finishReason:", candidate.finishReason,
            "\n  candidate.finishMessage:", JSON.stringify(candidate.finishMessage || null),
            "\n  candidate.content.parts:", parts.slice(0, this.abnormalFinishContentLimit()),
            "\n  candidate.safetyRatings:", JSON.stringify(candidate.safetyRatings || null),
            "\n  json.promptFeedback:", JSON.stringify(json.promptFeedback || null));
    }

    /**
   * @description The most characters of an abnormal finish's parts to log.
   * @returns {Number}
   * @category Data Processing
   */
    abnormalFinishContentLimit () {
        return 4000;
    }

    /**
   * @description Returns a dictionary of stop reason codes and their descriptions.
   * @returns {Object} A dictionary of stop reasons.
   * @category Request State
   */
    stopReasonDict () {
        return {
            "FINISH_REASON_UNSPECIFIED": "Default value. This value is unused.",
            "STOP": "Natural stop point of the model or provided stop sequence.",
            "MAX_TOKENS": "The maximum number of tokens as specified in the request was reached.",
            "SAFETY": "The candidate content was flagged for safety reasons.",
            "RECITATION": "The candidate content was flagged for recitation reasons.",
            "BLOCKLIST": "The candidate content was flagged for using a blocked term.",
            "PROHIBITED_CONTENT": "The candidate content was flagged for prohibited content.",
            "SPII": "The candidate content was flagged for sensitive personally identifiable information.",
            "MALFORMED_FUNCTION_CALL": "The model generated an invalid function call.",
            "MALFORMED_RESPONSE": "The model produced a response the API could not parse (often transient, or triggered by specific content while thinking/streaming).",
            "IMAGE_SAFETY": "Generated image content was flagged for safety reasons.",
            "OTHER": "Unknown reason."
        };
    }

    /**
   * @description Checks if the request stopped due to reaching the maximum token limit.
   * @returns {boolean} True if stopped due to max tokens, false otherwise.
   * @category Request State
   */
    stoppedDueToMaxTokens () {
        return this.stopReason() === "MAX_TOKENS";
    }

    /**
   * @description Gemini stop reasons worth retrying. MALFORMED_RESPONSE is the
   * important one: per stopReasonDict above it is "often transient", and it
   * arrives on an HTTP 200, so no status-code check can see it. Without this
   * override Gemini inherited the base class's empty set and retried nothing —
   * a transient parse failure ended the turn outright.
   *
   * MALFORMED_FUNCTION_CALL is retried too. Our Gemini requests declare no
   * native function tools (tool calls are written in the reply's text), so
   * there is no schema of ours for the call to break: the model slipped into
   * its built-in call format: a chance slip, not a fault in what we sent,
   * so a second sample can succeed. Gemini 4 Hydrogen did it on 3 of 43 GM
   * turns in one session
   * (2026-12-08), each ending the turn with "The reply could not be
   * finished".
   *
   * Deliberately excluded: SAFETY, RECITATION, BLOCKLIST, PROHIBITED_CONTENT,
   * SPII, IMAGE_SAFETY (content decisions — an identical retry gets an
   * identical refusal) and MAX_TOKENS (handled by continuation).
   *
   * Matched against the stop error's name, which SvAiRequest.stopError()
   * sets to the stop reason.
   * @returns {Set}
   * @category Error Handling
   */
    retriableStopReasons () {
        return new Set(["MALFORMED_RESPONSE", "MALFORMED_FUNCTION_CALL", "OTHER"]);
    }

    /**
     * @description A 400 to a request whose system_instruction is very large
     * is Gemini refusing its length, as it did from 2026-09-14 (see
     * SvGeminiService.largeSystemInstructionChars). Send the request again
     * with the system text opening the contents, and have the service lay
     * out later requests that way too. Any other failure takes the usual
     * path.
     * @param {Error} e
     * @category Error Handling
     */
    classifyRecovery (e) {
        if (this.isRefusedSystemInstruction()) {
            this.resendWithSystemTextInContents(e);
            return;
        }
        super.classifyRecovery(e);
    }

    /**
     * @description Whether this failure is a 400 to a system_instruction
     * above the size Gemini once refused.
     * @returns {Boolean}
     * @category Error Handling
     */
    isRefusedSystemInstruction () {
        const xhrRequest = this.currentXhrRequest();
        if (!xhrRequest || xhrRequest.statusCode() !== 400) {
            return false;
        }
        return this.systemInstructionText().length > SvGeminiService.shared().largeSystemInstructionChars();
    }

    /**
     * @description The prepared body's system_instruction text ("" when it has none).
     * @returns {String}
     * @category Error Handling
     */
    systemInstructionText () {
        const instruction = this.bodyJson().system_instruction;
        return instruction ? instruction.parts.map(part => part.text || "").join("") : "";
    }

    /**
     * @description Moves the system_instruction text to the front of the
     * first user turn (the layout Gemini accepts at any length) and sends
     * the request again.
     * @param {Error} e
     * @category Error Handling
     */
    resendWithSystemTextInContents (e) {
        SvGeminiService.shared().setSystemInstructionIsRefused(true);
        const body = this.bodyJson();
        const firstPart = body.contents[0].parts[0];
        firstPart.text = this.systemInstructionText() + "\n\n" + firstPart.text;
        delete body.system_instruction;
        console.warn(this.logPrefix(), "Gemini refused a " + firstPart.text.length + "-char system_instruction; resending it as the first turn");
        e.message = "Resending the request with the system prompt as the first turn";
        e.svIsRetrying = true;
        this.retryWithDelay(0);
    }

}).initThisClass();
