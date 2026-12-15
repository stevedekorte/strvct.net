"use strict";

/**
 * @module library.services.AiServiceKit.Tools.Calls
 */

/**
 * @class SvToolCall_parsing
 * @extends SvToolCall
 * @classdesc Reading a call from its tag text: the JSON, repaired when it
 * can be, and a call that cannot be read settled as a parse error the AI can
 * correct (split from SvToolCall.js, unchanged).
 */
(class SvToolCall_parsing extends SvToolCall {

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

                    const errorString = repairShop.errorString() || "the tool call is not valid JSON, and it could not be repaired"; // errorString() may be null, which read as the error "null"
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

}.initThisCategory());
