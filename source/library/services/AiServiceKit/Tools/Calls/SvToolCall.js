"use strict";

/**
* @module library.services.AiServiceKit.Tools.Calls
* @class SvToolCall
* @extends SvJsonDictionaryNode
* @classdesc A specific tool invocation.

Example Tool call format:

<tool-call>
{
  "toolName": "<tool_name>",
  "parameters": {
    ... // key-value pairs specific to the tool
  {
    "toolName": "getWeather",
    "parameters": {
      "location": "San Francisco",
      "unit": "celsius"
    }
  }
</tool-call>

*/

(class SvToolCall extends SvJsonDictionaryNode {

    static jsonSchemaDescription () {
        return `Generic format for Assistant API call to make an '" + this.svType() + "' tool call.
    See schema for the particular tool call (whose name is in the toolName property) for the expected "parameters" property schema.`;
    }

    static toolCallJsonSchemaForToolDefinition (toolDefinition, refSet = new Set()) {
    // only the SvToolCall class should know what it's schema is
    //const schema = this.asRootJsonSchema(new Set()).deepCopy();
        const schema = this.asJsonSchema(new Set()).deepCopy();

        const method = toolDefinition.toolMethod();
        const toolName = method.assistantToolName();

        schema["$id"] = toolName + "_SvToolCall";
        schema.description = method.description();
        schema.properties.toolName = { "const": toolName };
        schema.properties.parameters = method.paramsSchema(refSet);
        if (method.requiredParameterNames().length > 0) {
            // a call that leaves the parameters out leaves its required ones out
            schema.required = (schema.required || []).filter(name => name !== "parameters").concat(["parameters"]);
        }
        return schema;
    }

    /**
   * Initializes the prototype slots.
   * @category Initialization
   */
    initPrototypeSlots () {

        {
            const slot = this.overrideSlot("jsonId", null);
            slot.setIsInJsonSchema(false);
        }

        {
            const slot = this.newSlot("toolCalls", null);
            slot.setDescription("Reference to the owner SvToolCalls instance.");
            slot.setSlotType("SvToolCalls");
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(false);
            slot.setCanEditInspection(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("toolDefinition", null);
            slot.setDescription("Reference to the tool definition.");
            slot.setSlotType("SvToolDefinition");
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("message", null);
            slot.setDescription("The message in the conversation in which the tool call was made."); // we should notify this of call completion/erros
            slot.setSlotType("SvAiResponseMessage");
            slot.setIsInJsonSchema(false);
            slot.setIsSubnodeField(false);
            slot.setCanEditInspection(false);
            slot.setShouldStoreSlot(true);
        }

        // ---- BEGIN SvToolCall JSON schema ----

        {
            const slot = this.newSlot("toolName", null); // set by tool call
            slot.setDescription("The name of the tool to call.");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(true);
            slot.setIsRequired(true);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("callId", null); // set by tool call
            slot.setDescription("A unique identifier for the call. The response will be tagged with this id.");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(true);
            slot.setIsRequired(true);
            slot.setShouldStoreSlot(true);

            slot.setPattern("^call_\\d+$");
        }

        // --- begin pass through JSON schema to method info ---

        {
            const slot = this.newSlot("parameters", {}); // pass through to method info
            slot.setDescription("JSON object of key/value parameters for the tool call.");
            slot.setSlotType("Object");
            slot.setAllowsNullValue(false);
            slot.setIsInJsonSchema(true);
            slot.setIsRequired(false);
        }

        {
            const slot = this.newSlot("toolNote", ""); // pass through to method info
            slot.setDescription("A note about the tool call which might contain info related to errors or retries. Purely for debugging purposes.");
            slot.setSlotType("String");
            slot.setAllowsNullValue(false);
            slot.setIsInJsonSchema(true);
            slot.setIsRequired(false);
        }

        /*
    {
        const slot = this.newSlot("refCallId", ""); // pass through to method info
        slot.setDescription("A callId of a tool call which this call is a retry of. Only set if this call is a retry.");
        slot.setSlotType("String");
        slot.setAllowsNullValue(false);
        slot.setIsInJsonSchema(true);
        slot.setIsRequired(false);
    }
        */

        // --- end pass through JSON schema to method info ---

        {
            const slot = this.newSlot("status", "queued");
            slot.setDescription("The status of the call.");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
            slot.setSyncsToView(true); // without this the inspector showed a completed call frozen at "queued"
            slot.setValidValues(["queued", "calling", "completed"]);
            // queued: tool is queued to be called
            // calling: tool is waiting for a setResult() call from the receiver of the tool call
            // completed: set once setResult() is called
        }

        // ---- END SvToolCall JSON schema ----

        {
            const slot = this.newSlot("callString", null); // do this at the string level in case there is a parse error and we need to ask for a correction
            slot.setInspectorPath("callString");
            slot.setDescription("JSON string for the call.");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("callJson", null); // do this at the string level in case there is a parse error and we need to ask for a correction
            slot.setDescription("JSON for the call.");
            slot.setSlotType("JSON Object");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(false);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("toolResult", null);
            slot.setDescription("A SvToolResult instance.");
            slot.setSlotType("SvToolResult"); // subclasses should override this a needed
            slot.setShouldJsonArchive(false);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("warning", null);
            slot.setDescription("A warning to include with the result — for issues that didn't fail the call (e.g. a duplicate copy of this call was found inside an ignored block such as <scene-description>).");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            // A function the tool implementation sets when its result depends on
            // state later calls of the same reply may still change (e.g. "this
            // room has no layout yet" before the reply's own layout call runs):
            // re-run when the reply's results are sent (refreshResultForSending).
            const slot = this.newSlot("resultRefresher", null);
            slot.setSlotType("Function");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setIsInJsonSchema(false);
        }

        {
            // For a call of the object-message verb: the message method it
            // names, once found (not stored). Unfound is not remembered: the
            // target may be made by an earlier call of the same reply.
            const slot = this.newSlot("resolvedMessageMethod", null);
            slot.setSlotType("Function");
            slot.setAllowsNullValue(true);
            slot.setShouldStoreSlot(false);
            slot.setIsInJsonSchema(false);
        }

        {
            const slot = this.newSlot("reminder", null);
            slot.setDescription("An advisory action reminder to include with the result — e.g. a housekeeping step the tool implementation knows is due at this moment (see SvToolResult.reminder).");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("sourceContextTagName", null);
            slot.setDescription("When set (e.g. 'scene-description'), this tool call's tag was found inside that (ignored) block instead of at the top level of the response — it is reported back to the AI but never executed.");
            slot.setSlotType("String");
            slot.setAllowsNullValue(true);
            slot.setShouldJsonArchive(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        // start time slot
        {
            const slot = this.newSlot("startTime", null);
            slot.setDescription("The start time of the tool call.");
            slot.setSlotType("Date");
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        // end time slot
        {
            const slot = this.newSlot("endTime", null);
            slot.setDescription("The end time of the tool call.");
            slot.setSlotType("Date");
            slot.setShouldJsonArchive(true);
            slot.setIsSubnodeField(true);
            slot.setCanEditInspection(false);
            slot.setIsInJsonSchema(false);
            slot.setShouldStoreSlot(true);
        }

        {
            const slot = this.newSlot("makeCallAction", null);
            slot.setInspectorPath("");
            slot.setLabel("Make Call");
            slot.setIsSubnodeField(true);
            slot.setSyncsToView(true);
            slot.setDuplicateOp("duplicate");
            slot.setSlotType("Action");
            //slot.setCanInspect(true);
            slot.setActionMethodName("makeCall");
        }
    }

    initPrototype () {
        this.setShouldStore(true);
        this.setShouldStoreSubnodes(false);
        this.setNodeCanReorderSubnodes(false);
        this.setCanDelete(false);
        this.setNodeCanAddSubnode(false);
        /*
        this.setSummaryFormat("{value}");
        this.setHasNewlineAfterSummary(true);
        */
    }

    toolDefinitionForToolName (toolName) {
        const toolCalls = this.toolCalls();
        if (!toolCalls) {
            const msg = "Tool call '" + this.toolName() + "' has a toolCalls slot that is null";
            console.error(msg);
            throw new Error(msg);
        }
        return toolCalls.toolDefinitionWithName(toolName);
    }

    findToolDefinition () {
        if (this.toolDefinition() === null) {
            const def = this.toolDefinitionForToolName(this.toolName());
            this.setToolDefinition(def);
        }
        return this.toolDefinition();
    }

    isQueued () {
        return this.status() === "queued";
    }

    isCalling () {
        return this.status() === "calling";
    }

    isCompleted () {
        return this.status() === "completed";
    }

    title () {
        return this.toolName();
    }

    subtitle () {
        return this.callId() + "\n" + this.status();
    }

    didUpdateSlotToolResult (oldValue, newValue) {
        if (this.startTime() !== null && newValue !== null) {
            this.onToolCallCompleted();
        }
    }

    identifierDescription () {
        const toolName = this.toolName() ? this.toolName() : "(unknown tool name)";
        const callId = this.callId() ? this.callId() : "(unknown call id)";
        return toolName + "-" + callId;
    }

    onToolCallCompleted () { // complete does not imply success or failure
        this.clearTimeoutNamed("stuckCallWatchdog"); // settled — disarm the watchdog (no-op if already fired/never armed)
        this.setEndTime(new Date());
        console.log(this.logPrefix() + "Tool call '" + this.identifierDescription() + "' completed in " + this.secondsToComplete() + "s");
    }

    secondsToComplete () {
        if (this.startTime() !== null && this.endTime() !== null) {
            return (this.endTime().getTime() - this.startTime().getTime()) / 1000;
        }
        return 0;
    }

    toolTarget () {
        let toolDefinition = this.toolDefinition();

        if (toolDefinition === null) {
            this.findToolDefinition();
            toolDefinition = this.toolDefinition();
        }

        if (toolDefinition === null) {
            throw new Error(this.logPrefix() + ".toolTarget() - Tool definition not found for tool call: " + this.toolName());
        }

        return toolDefinition.toolTarget();
    }

    parametersDict () {
        const json = this.callJson();
        return json ? json.parameters : undefined; // none after a parse error
    }

    // --- options: the tool's, or its message's ---

    /**
     * @description For a call of the object-message verb, the message method
     * it names on its target (SvObjectMessageDispatcher), or null: for any
     * other tool, or while the target or method cannot be found.
     * @returns {Function|null}
     * @category Options
     */
    messageMethod () {
        if (this.resolvedMessageMethod()) {
            return this.resolvedMessageMethod();
        }
        const definition = this.toolDefinition();
        if (!definition || !definition.toolMethod().isObjectMessageVerb()) {
            return null;
        }
        const method = SvObjectMessageDispatcher.clone().setRoot(this.toolTarget()).messageMethodFor(this);
        this.setResolvedMessageMethod(method);
        return method;
    }

    /**
     * @description The method whose option applies: an object message's
     * own, when it declared that option, or else the tool's. A message that
     * declares nothing behaves as its verb does.
     * @param {String} metaKey - The option's metadata key ("toolTiming", "isBlockingTool", ...).
     * @returns {Function}
     * @category Options
     */
    optionMethod (metaKey) {
        const message = this.messageMethod();
        return (message && message.hasMetaProperty(metaKey)) ? message : this.toolDefinition().toolMethod();
    }

    isOnStreamTool () {
        return this.optionMethod("toolTiming").callsOnStreamTool();
    }

    isBlockingTool () {
        return this.optionMethod("isBlockingTool").isBlockingTool();
    }

    isExternallyCompletedTool () {
        return this.optionMethod("isExternallyCompletedTool").isExternallyCompletedTool();
    }

    isSilentSuccess () {
        return this.optionMethod("isSilentSuccess").isSilentSuccess();
    }

    isSilentError () {
        return this.optionMethod("isSilentError").isSilentError();
    }

    // make call

    async makeCall () {
        assert(this.isQueued(), "Tool call is not queued, it's '" + this.status() + "', but we haven't done makeCall() yet");

        try {
            this.setStatus("calling");
            this.armStuckCallWatchdogIfNeeded();
            const toolTarget = this.toolTarget();
            const method = toolTarget.methodNamed(this.toolDefinition().name());
            if (Type.isAsyncFunction(method)) {
                this.settleWithAnswer(await method.apply(toolTarget, [this])); // a rejection is caught below
            } else {
                this.settleWithAnswerWhenReady(this.applyMethodInTransaction(method, toolTarget));
            }
        } catch (e) {
            console.error("---- TOOLCALL ERROR: ", e, " Error making tool call: " + this.toolDefinition().name());
            if (this.isCompleted()) {
                if (!this.hasError()) {
                    console.error(this.logPrefix() + "'" + this.toolName() + "' reported success, then threw: what it changed may have been rolled back", e);
                }
                return; // the method reported its own outcome before the throw (a poisoned transaction after a refused patch)
            }
            this.handleCallError(e);
        }
    }

    /**
     * @description A tool method settles its call (setCallResult /
     * setCallError, now or later, as a dice roll waits for the player), or
     * answers its result: a value it returns, or a promise's, settles the
     * call if the method did not. Undefined leaves the call to be settled
     * later. An object message answers the same way.
     * @param {*} answer - What the method returned (after any await).
     * @category Making Calls
     */
    settleWithAnswer (answer) {
        if (answer === undefined || this.isCompleted()) {
            return;
        }
        if (!Type.isJsonType(answer)) {
            this.handleCallError(new Error("the tool method answered a " + Type.typeName(answer) + ", which is not JSON; it should answer a JSON value or settle the call itself"));
            return;
        }
        this.setCallResult(answer);
    }

    /**
     * @description For a synchronous method: settles with its answer, or,
     * when it answered a promise (it started async work), with what the
     * promise answers. A rejection settles the call as an error, so a
     * blocking call cannot stay "calling" with the chat input disabled.
     * @param {*} answer
     * @category Making Calls
     */
    settleWithAnswerWhenReady (answer) {
        if (!answer || typeof answer.then !== "function") {
            this.settleWithAnswer(answer);
            return;
        }
        answer.then((value) => this.settleWithAnswer(value), (e) => {
            if (!this.isCompleted()) {
                this.handleCallError(Type.isError(e) ? e : new Error(String(e)));
            }
        });
    }

    /**
     * @description Runs a synchronous tool method. With
     * SvTransactionContext.toolCallsUseTransactions(), it runs inside its
     * target's pool transaction (Plans/Client Transactions, M2): if it throws,
     * everything it changed is rolled back and the error says so. An async
     * method is never wrapped: a transaction cannot span an await.
     * @param {Function} method
     * @param {Object} toolTarget
     * @returns {*} the method's result
     * @category Transactions
     */
    applyMethodInTransaction (method, toolTarget) {
        const pool = SvTransactionContext.toolCallsUseTransactions() ? SvObjectPool.poolOfObject(toolTarget) : null;
        if (!pool) {
            return method.apply(toolTarget, [this]);
        }
        try {
            return pool.transaction(() => method.apply(toolTarget, [this]));
        } catch (e) {
            throw this.rolledBackError(e);
        }
    }

    rolledBackError (e) {
        const error = Error.normalizeError(e);
        const rolledBack = new Error(error.message + " (Rolled back: nothing this call changed was kept.)");
        rolledBack.extraMessage = error.extraMessage;
        rolledBack.stack = error.stack;
        return rolledBack;
    }

    // --- stuck-call watchdog ---

    // A blocking tool call gates acceptsChatInput() until it settles (success or
    // error). Tools are trusted to settle themselves via setCallResult() /
    // handleCallError(), but a hang, a logic bug, or an unobserved async rejection
    // would leave the call stuck at "calling" and the chat input dead with no
    // recovery. This watchdog force-errors a still-"calling" blocking call after a
    // generous timeout, settling it as a normal completed-with-error result.
    // Tools completed by an external/user action (rollRequest waits for the user
    // to roll) opt out via setIsExternallyCompletedTool(true) — their "calling"
    // wait is legitimate and unbounded, so we must not auto-error them.
    stuckCallTimeoutMs () {
        return 60 * 1000;
    }

    armStuckCallWatchdogIfNeeded () {
        if (!this.toolDefinition() || !this.isBlockingTool() || this.isExternallyCompletedTool()) {
            return;
        }
        this.addTimeout(() => {
            if (this.isCalling()) {
                const secs = this.stuckCallTimeoutMs() / 1000;
                console.warn(this.logPrefix(), "stuck-call watchdog: '" + this.identifierDescription() + "' never settled after " + secs + "s — force-erroring so the chat input recovers");
                this.handleCallError(new Error("Tool call '" + this.identifierDescription() + "' did not complete within " + secs + "s and was timed out."));
            }
        }, this.stuckCallTimeoutMs(), "stuckCallWatchdog");
    }

    hasToolDefinition () {
        return this.toolDefinition() !== null;
    }

}.initThisClass());
