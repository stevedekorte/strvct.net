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

}.initThisCategory());
