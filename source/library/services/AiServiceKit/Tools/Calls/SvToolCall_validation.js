"use strict";

/**
 * @module library.services.AiServiceKit.Tools.Calls
 */

/**
 * @class SvToolCall_validation
 * @extends SvToolCall
 * @classdesc Checking a call against its tool's JSON schema before it runs;
 * a call that breaks it settles as an error naming the schema (split from
 * SvToolCall.js, unchanged).
 */
(class SvToolCall_validation extends SvToolCall {

    assertValidCall () {
        if (this.refuseUndeclaredParameters()) {
            return;
        }
        this.assertValidToolCallSchema();
    }

    /**
     * @description Settles the call as an error when its parameters name one
     * the tool does not declare (a misspelling, or another tool's), naming
     * each and listing the declared ones, an optional one marked "?".
     * Checked before the schema, whose own message does not name them.
     * @returns {Boolean} true if the call was refused
     * @category Validation
     */
    refuseUndeclaredParameters () {
        const method = this.toolDefinition().toolMethod();
        const unknown = method.undeclaredParameterNames(this.callJson().parameters);
        if (unknown.length === 0) {
            return false;
        }
        const toolName = method.assistantToolName();
        const e = new Error(this.invariantErrorMessage({ field: "parameters", given: unknown.join(", "),
            legal: method.parametersSignature() || "(" + toolName + " takes no parameters)",
            hint: unknown.map(name => "'" + name + "'").join(", ") + (unknown.length === 1 ? " is not a parameter" : " are not parameters") + " of " + toolName + "; check the spelling against the declared ones and resend" }));
        e.extraMessage = "The parameters of " + toolName + ":\n" + JSON.stringify(method.paramsSchema(new Set()), null, 2);
        this.handleCallError(e);
        return true;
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
        validator.setJsonSchema(this.toolDefinition().completeCallJsonSchema());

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

    /**
     * @description The schemas of the classes a call schema refers to, and
     * of the classes those refer to, by type name.
     * @param {Set} refSet
     * @returns {Object}
     * @category Validation
     */
    static definitionsForRefSet (refSet) {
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

}.initThisCategory());
