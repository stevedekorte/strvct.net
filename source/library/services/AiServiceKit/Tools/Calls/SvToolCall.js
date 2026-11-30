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

    doesWaitForMessageCompletion () {
        return this.toolDefinition().doesWaitForMessageCompletion();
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

    handleCallString (callString) {
        this.setStartTime(new Date());
        this.setCallString(callString);
        if (callString !== null) {
            this.parseCallString();
        }
    }

    parseCallString () {
        try {
            let callString = this.callString();

            if (!callString.isValidJson()) {
                console.error("Error parsing tool call. Attempting to fix with SvBasicJsonRepairShop.");

                const repairShop = new SvBasicJsonRepairShop();
                repairShop.setJsonString(callString);
                repairShop.setLogEnabled(true);
                repairShop.repair();

                if (!repairShop.isValid()) {
                    repairShop.setJsonString(callString); // so we get the error on the original string?
                    repairShop.repair();

                    repairShop.setJsonString(callString); // so we get the error on the original string?

                    const errorString = repairShop.errorString();
                    const error = new Error(errorString);
                    this.handleParseError(error);
                    return;
                }

                callString = repairShop.jsonString();
                this.setCallString(callString); // so we don't have to fix it again
            }

            const json = JSON.parse(callString);
            this.setCallJson(json);

            assert(this.callJson().toolName, "toolName is required");
            assert(Type.isString(this.callJson().toolName), "toolName must be a string");

            assert(this.callJson().callId, "callId is required");
            assert(Type.isString(this.callJson().callId), "callId must be a string");

        } catch (e) {
            this.handleParseError(e);
        }
    }

    didUpdateSlotCallJson (oldValue, newValue) {
        if (oldValue !== this.callJson() && newValue !== null) {
            this.setToolName(newValue.toolName);
            this.setCallId(newValue.callId);
        }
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

    assertValidCall () {
        this.assertValidToolCallSchema();
        // this.assertValidParametersSchema();
    }

    descriptionForSchemaValidationError (errorString) {
        const callSchema = SvToolCall.toolCallJsonSchemaForToolDefinition(this.toolDefinition());

        const parts = [];
        parts.push("--------------------------------");
        parts.push("Error during schema validation:");
        parts.push(errorString);
        parts.push("--------------------------------");
        parts.push("Call schema:");
        parts.push(JSON.stringify(callSchema, null, 2));
        parts.push("--------------------------------");
        return parts.join("\n");
    }

    descriptionForJsonValidationError (errorString) {
        const callSchema = SvToolCall.toolCallJsonSchemaForToolDefinition(this.toolDefinition());
        const callJson = this.callJson();

        const parts = [];
        parts.push("Error during schema validation:");
        parts.push(errorString);
        parts.push("--------------------------------");
        parts.push("Call schema:");
        parts.push(JSON.stringify(callSchema, null, 2));
        parts.push("--------------------------------");
        parts.push("Call JSON:");
        parts.push(JSON.stringify(callJson, null, 2));
        parts.push("--------------------------------");
        return parts.join("\n");
    }

    assertValidToolCallSchema () {
        const validator = new AjvValidator();

        // Use asRootJsonSchema from the Function class which already builds a complete schema with definitions
        const refSet = new Set();
        const callSchema = SvToolCall.toolCallJsonSchemaForToolDefinition(this.toolDefinition(), refSet);
        const definitions = this.definitionsForRefSet(refSet);
        if (Type.isUndefined(callSchema.definitions)) {
            callSchema.definitions = {};
        }
        Object.assign(callSchema.definitions, definitions);

        validator.setJsonSchema(callSchema);

        // See if our own SvToolCall schema is valid
        if (validator.hasError()) {
        // UH OH: our own Schema is invalid - this is not an LLM error
            const errorString = validator.errorMessageForLLM();
            const description = this.descriptionForSchemaValidationError(errorString);
            console.error(this.logPrefix(), description);
            const e = new Error(errorString);
            throw e;
        }

        // Now see if the call JSON is is valid against our own SvToolCall schema
        const isValid = validator.validate(this.callJson());
        if (!isValid) {
            const errorString = validator.errorMessageForLLM();
            const description = this.descriptionForJsonValidationError(errorString);
            console.error(this.logPrefix(), description);
            const e = new Error(errorString);
            this.handleCallError(e);
        }

    }

    definitionsForRefSet (refSet) {
        const definitions = {};
        const fullRefSet = new Set(refSet);

        while (refSet.size > 0) {
            const newRefSet = new Set();
            for (const referencedClass of refSet) {
                const typeName = referencedClass.svType();
                const typeSchema = referencedClass.asJsonSchema(newRefSet);
                definitions[typeName] = typeSchema;
            }
            refSet = newRefSet.difference(fullRefSet); // only the items in newRefSet that are not in fullRefSet
            fullRefSet.addAll(newRefSet);
        }
        return definitions;
    }

    handleParseError (e) {
    //throw new Error(this.svType() + " Error parsing call string: " + e.message);

        // we need the callId to report the error - let's try to extract it
        const jsonRepairShop = new JsonRepairShop();
        jsonRepairShop.setJsonString(this.callString());
        const callId = jsonRepairShop.extractProperty("callId");

        if (callId !== undefined) {
            this.setCallId(callId);
        } else {
            console.warn("Failed to extract callId after parse error from call string: " + this.callString());
        }

        const toolName = jsonRepairShop.extractProperty("toolName");
        if (toolName !== undefined) {
            this.setToolName(toolName);
        } else {
            console.warn("Failed to extract toolName after parse error from call string: " + this.callString());
        }

        if (callId === undefined || toolName === undefined) {
            console.warn("Failed to extract callId or toolName after parse error from call string: " + this.callString());
            console.warn("So we'll report back what we have and hope the AI can figure it out.");
        }

        // Add parse-specific information to the error
        e.name = "ToolCallParseError";
        e.extraMessage = "Error parsing tool call JSON. Please fix the call string and try again.";

        if (this.sourceContextTagName()) {
            const ctx = this.sourceContextTagName();
            e.extraMessage = "NOTE: this tool call was found inside a <" + ctx + "> block — tool calls inside <" + ctx +
                "> are never executed. Emit tool calls at the top level of your response, after the closing </" + ctx + "> tag. " +
                e.extraMessage;
        }

        if (toolName !== undefined) {
        // lets get the tool definition schema so we can remind the AI of the expected format
            const toolDefinition = this.toolDefinitionForToolName(toolName);
            if (toolDefinition !== null) {
                const toolCallSchema = SvToolCall.toolCallJsonSchemaForToolDefinition(toolDefinition);
                const toolCallSchemaString = JSON.stringify(toolCallSchema, null, 2);
                e.extraMessage += "\nThe '" + toolName + "' tool call schema is\n " + toolCallSchemaString;
            }
        }

        // Report parse error to the server if SvApp is available
        try {
            const errorData = {
                name: "ToolCallParseError",
                message: e.message,
                extraMessage: e.extraMessage,
                stack: e.stack,
                toolCall: {
                    toolName: this.toolName(),
                    callId: this.callId(),
                    callString: this.callString()
                }
            };

            SvErrorReport.asyncSend(e, errorData).catch(error => {
                console.error("Failed to report tool call parse error:", error);
            });
        } catch (reportError) {
            console.error("Error while trying to report tool call parse error:", reportError);
        }

        this.handleCallError(e);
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
        return this.callJson().parameters;
    }

    // helpers

    isOnStreamTool () {
        return this.toolDefinition().toolMethod().callsOnStreamTool();
    }

    isOnCompletionTool () {
        return this.toolDefinition().toolMethod().callsOnCompletionTool();
    }

    isOnNarrationTool () {
        return this.toolDefinition().toolMethod().callsOnNarrationTool();
    }

    isBlockingTool () {
        return this.toolDefinition().toolMethod().isBlockingTool();
    }

    // make call

    async makeCall () {
        assert(this.isQueued(), "Tool call is not queued, it's '" + this.status() + "', but we haven't done makeCall() yet");

        try {
            this.setStatus("calling");
            this.armStuckCallWatchdogIfNeeded();

            let toolTarget = this.toolTarget();
            let methodName = this.toolDefinition().name();
            let method = toolTarget.methodNamed(methodName);
            //const parametersDict = this.parametersDict();

            // should we instantiate the parameter objects and replace them as values in the json, or just pass the json?
            // we should probably do the latter as it's more flexible
            // however, we don't want each tool call method to have to repeat code to:
            // - parse the parameters,
            // - instantiate the parameter objects
            // - potentially deal with errors such as:
            //   - invalid spec errors
            //   - missing required parameters
            //   - invalid parameter types
            //   - unknown parameters
            //   - etc.

            // Call the method and handle both sync and async functions
            const isAsync = Type.isAsyncFunction(method);

            // note: we don't use the return value, instead we rely on the tool method to call setCallResult() or handleCallError() when the result is ready.
            if (isAsync) {
                await method.apply(toolTarget, [this]); // a rejection here is caught by the outer try/catch
            } else {
                // A non-async tool method may kick off async work and return a
                // promise. If that promise rejects, the outer try/catch (which has
                // already returned) never sees it — leaving a blocking call stuck
                // at "calling" forever and the chat input disabled. Route the
                // rejection to handleCallError so it settles as a normal
                // completed-with-error result the AI can react to.
                const result = this.applyMethodInTransaction(method, toolTarget);
                if (result && typeof result.then === "function") {
                    result.then(undefined, (e) => {
                        if (!this.isCompleted()) {
                            this.handleCallError(Type.isError(e) ? e : new Error(String(e)));
                        }
                    });
                }
            }

            // NOTES:
            // 1) there are methods that don't immediately return a value, such as dice rolls,
            // so we need to be able to return *without* having a result value yet and
            // leave it up to the method to call setCallResult() when the result is ready.
            // or handleCallError() if there is an error.

            // we also have to catch the errors that are thrown from the method

            /*
            let resultValue = method.apply(toolTarget, [this]);
            if (Type.isUndefined(resultValue)) {
                resultValue = null; // should we make this more strict and throw an error?
            }
            this.handleCallSuccess(resultValue);
            */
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
        const method = this.toolDefinition() && this.toolDefinition().toolMethod();
        if (!method) return;
        if (!method.isBlockingTool()) return;
        if (method.isExternallyCompletedTool()) return;
        this.addTimeout(() => {
            if (this.isCalling()) {
                const secs = this.stuckCallTimeoutMs() / 1000;
                console.warn(this.logPrefix(), "stuck-call watchdog: '" + this.identifierDescription() + "' never settled after " + secs + "s — force-erroring so the chat input recovers");
                this.handleCallError(new Error("Tool call '" + this.identifierDescription() + "' did not complete within " + secs + "s and was timed out."));
            }
        }, this.stuckCallTimeoutMs(), "stuckCallWatchdog");
    }

    newToolResult () {
        const r = SvToolResult.clone();
        r.setCallId(this.callId());
        r.setToolName(this.toolName());
        r.setToolCall(this);
        if (this.warning()) {
            r.setWarning(this.warning());
        }
        if (this.reminder()) {
            r.setReminder(this.reminder());
        }
        return r;
    }

    /**
     * @description Re-computes a successful result through its resultRefresher,
     * once every call of the reply has run, so the result describes the state
     * the AI will act on — not the state partway through its own reply. A
     * refresher that throws leaves the result as it was.
     * @returns {SvToolCall} This instance.
     * @category Results
     */
    refreshResultForSending () {
        const refresher = this.resultRefresher();
        const result = this.toolResult();
        if (!refresher || !result || result.status() !== "success") {
            return this;
        }
        try {
            this.setRefreshedResult(refresher());
        } catch (e) {
            console.warn(this.logPrefix(), "result refresh failed for " + this.identifierDescription() + ":", e && e.message);
        }
        return this;
    }

    setRefreshedResult (resultValue) {
        const result = this.toolResult();
        const tooLarge = this.oversizedResultError(resultValue);
        if (tooLarge) {
            result.setResult(null);
            result.setStatus("failure");
            result.setError(tooLarge.message);
            return this;
        }
        result.setResult(resultValue);
        return this;
    }

    /**
     * @description A result too large to send (over the toolkit's
     * maxToolResultChars) fails its call instead, telling the AI to ask for
     * less; null when it fits.
     * @param {*} resultValue - The result's JSON value.
     * @returns {Error|null}
     * @category Results
     */
    oversizedResultError (resultValue) {
        const kit = this.toolCalls() ? this.toolCalls().assistantToolKit() : null;
        const limit = kit ? kit.maxToolResultChars() : Infinity;
        const size = (resultValue === undefined) ? 0 : JSON.stringify(resultValue).length;
        if (size <= limit) {
            return null;
        }
        return new Error("this call's result is " + Math.round(size / 1000) + "k characters, over the " + Math.round(limit / 1000)
            + "k a single tool result may send, so it was not sent. Ask for less: a narrower selection, a lower level of detail, or fewer items per call.");
    }

    /**
     * @description Attaches a warning to this call. Warnings ride back to the AI
     * inside the call's tool-call-result (for issues that don't fail the call,
     * e.g. a duplicate copy of the call found inside an ignored block). If the
     * result already exists (call settled, response not yet sent), the warning
     * is copied onto it directly.
     * @param {string} warningText - The warning to add.
     * @returns {SvToolCall} This instance.
     * @category Results
     */
    addWarning (warningText) {
        const combined = this.warning() ? (this.warning() + "\n" + warningText) : warningText;
        this.setWarning(combined);
        if (this.toolResult()) {
            this.toolResult().setWarning(combined);
        }
        return this;
    }

    /**
     * @description Attaches an advisory action reminder to this call — rides
     * back to the AI inside the tool-call-result's `reminder` field. Usually
     * set declaratively via the tool definition's resultReminderMethodName
     * (evaluated in handleCallSuccess), but tool implementations may also
     * call it directly for conditional, mid-call advisories.
     * @param {string} reminderText - The reminder to add.
     * @returns {SvToolCall} This instance.
     * @category Results
     */
    addReminder (reminderText) {
        const combined = this.reminder() ? (this.reminder() + "\n" + reminderText) : reminderText;
        this.setReminder(combined);
        if (this.toolResult()) {
            this.toolResult().setReminder(combined);
        }
        return this;
    }

    /**
     * @description If the tool definition declares a resultReminderMethodName,
     * call it on the tool target with this call and attach any non-empty
     * string it returns. Advisory only — a provider error must never fail a
     * successful call.
     * @category Results
     */
    applyDeclaredResultReminder () {
        try {
            const toolDef = this.toolDefinition();
            const methodName = toolDef && toolDef.resultReminderMethodName ? toolDef.resultReminderMethodName() : null;
            if (!methodName) {
                return;
            }
            const target = toolDef.toolTarget();
            const method = target ? target[methodName] : null;
            if (!method) {
                console.warn("[SvToolCall] resultReminderMethodName '" + methodName + "' not found on tool target for '" + this.toolName() + "'");
                return;
            }
            const text = method.call(target, this);
            if (Type.isString(text) && text.trim().length > 0) {
                this.addReminder(text);
            }
        } catch (e) {
            console.warn("[SvToolCall] result reminder provider failed for '" + this.toolName() + "':", e && e.message);
        }
    }

    /**
     * @description Reports the outcome. Inside a tool call's transaction this
     * runs outside it: the result, and the follow-up it sends the AI, must
     * survive a rollback of what the call did.
     * @param {*} resultValue
     * @category Results
     */
    handleCallSuccess (resultValue) {
        return SvTransactionContext.runOutside(() => this.reportCallSuccess(resultValue));
    }

    reportCallSuccess (resultValue) {
        try {
            Type.assertIsJsonType(resultValue);
        } catch (e) {
            console.error("Error asserting that resultValue is a JSON type: " + e.message);
            Type.assertIsJsonType(resultValue);
        }

        const tooLarge = this.oversizedResultError(resultValue);
        if (tooLarge) {
            return this.handleCallError(tooLarge);
        }

        this.setStatus("completed");

        this.applyDeclaredResultReminder();

        const r = this.newToolResult();
        r.setResult(resultValue);
        r.setStatus("success");
        this.setToolResult(r);
        this.toolCalls().onToolCallComplete(this);
    }

    handleCallError (e) {
        return SvTransactionContext.runOutside(() => this.reportCallError(e));
    }

    reportCallError (e) {
        this.setStatus("completed");

        if (!Type.isError(e)) {
            e = new Error("handleCallError requires an Error instance");
        }

        console.error("---- TOOLCALL ERROR: " + this.svType() + " Error handling tool call: " + e.message);
        const r = this.newToolResult();
        r.setStatus("failure");
        r.setError(e.message);
        if (e.extraMessage) {
            r.setExtraMessage(e.extraMessage);
        }
        this.setToolResult(r);
        this.toolCalls().onToolCallComplete(this);

        this.reportError(e);
    }

    reportError (e) {
        // Report error to the server if SvApp is available
        const errorData = {
            name: "ToolCallError",
            message: e.message,
            extraMessage: e.extraMessage || null,
            stack: e.stack ? String(e.stack) : null,
            toolCall: {
                toolName: this.toolName(),
                callId: this.callId(),
                status: this.status(),
                toolTarget: this.toolTarget().svType(),
                //toolTargetJson: this.toolTarget().asJson()
            }
        };

        // Add call JSON if available
        if (this.callJson()) {
            errorData.toolCall.parameters = this.callJson().parameters;
        }

        // Don't block execution, send asynchronously
        SvErrorReport.asyncSend(e, errorData);
    }

    hasError () {
        const r = this.toolResult();
        return r !== null && r.hasError();
    }

    hasToolDefinition () {
        return this.toolDefinition() !== null;
    }

    setCallResult (json) {
        // called by the tool method to set the result value
        this.handleCallSuccess(json);
        return this;
    }

    setCallError (error) {
        // called by the tool method to set the error value
        const normalizedError = Error.normalizeError(error);
        console.error(this.logPrefix() + "'" + this.toolName() + "' tool call failed with error: ", normalizedError.message);
        this.handleCallError(normalizedError);
        return this;
    }

    /**
     * @description The standard way for a tool method to report a server-side
     * invariant violation (the value validated structurally but is illegal —
     * out of range, references a missing entity, breaks a game rule). Fixes
     * the message shape so every invariant error tells the model the same
     * four things: which field, what it sent, what would be legal, and what
     * to do about it. Example:
     *   toolCall.invariantError({ field: "targetNumber", given: 500,
     *       legal: "1..30", hint: "use the DC from the check being made" });
     * → "invalid 'targetNumber': got 500; legal: 1..30. Use the DC from the
     *    check being made."
     * @param {Object} spec - { field, given, legal, hint } (all optional but
     *   at least one of field/legal/hint should be provided).
     * @returns {SvToolCall}
     * @category Tool Errors
     */
    invariantError (spec = {}) {
        return this.setCallError(new Error(this.invariantErrorMessage(spec)));
    }

    /**
     * @description Composes the standard invariant-violation message (pure —
     * see invariantError for the shape rationale and an example).
     * @param {Object} spec - { field, given, legal, hint }.
     * @returns {String}
     * @category Tool Errors
     */
    invariantErrorMessage ({ field, given, legal, hint } = {}) {
        const parts = [];
        parts.push(field ? ("invalid '" + field + "'") : "invariant violation");
        if (given !== undefined) {
            parts.push("got " + JSON.stringify(given));
        }
        if (legal !== undefined) {
            parts.push("legal: " + legal);
        }
        let msg = parts.join("; ") + ".";
        if (hint) {
            msg += " " + hint.charAt(0).toUpperCase() + hint.slice(1) + (hint.endsWith(".") ? "" : ".");
        }
        return msg;
    }

    // --- Extract callId from invalid JSON ---

    extractCallIdFromInvalidJson (invalidJsonString) {
        try {
            // Try to repair the JSON
            const repairedJson = jsonRepair(invalidJsonString);
            // Parse the repaired JSON
            const parsedJson = JSON.parse(repairedJson);
            // Return the callId if it exists
            return parsedJson.callId; // TODO: handle the case where callId is not a string
        } catch (error) {
            console.error("Failed to repair JSON:", error);
            // Fall back to regex approach if repair fails
            return this.extractCallIdWithRegex(invalidJsonString);
        }
    }

    extractCallIdWithRegex (invalidJsonString) {
        // This regex looks for "callId": followed by a string or number value
        const callIdRegex = /"callId"\s*:\s*(?:"([^"]*)"|([\d]+))/;
        const match = invalidJsonString.match(callIdRegex);

        if (match) {
            // Return either the string value (match[1]) or the numeric value (match[2])
            return match[1] || match[2];
        }

        return null; // No callId found
    }

    shutdown () {
        // TODO: send shutdown messages to active/open subtasks?
        this.setStatus("completed");
        this.setToolResult("aborted by call to SvToolCall.shutdown()");
        return this;
    }

}.initThisClass());
