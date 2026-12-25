"use strict";

/**
 * @module library.services.AiServiceKit.Tools.Messages
 */

/**
 * @class SvObjectMessageDispatcher
 * @extends ProtoClass
 * @classdesc Delivers the AI's object messages. A message is a call of the
 * object-message verb, an ordinary tool (setIsObjectMessageVerb(true)) whose
 * parameters are
 *
 *     { target: "<jsonId>", message: { method: "<name>", args: { … } } }
 *
 * The call is checked against the verb's schema like any tool call; `args`
 * is any object there. Here the target is found by its jsonId within the
 * root (an assistant's own part of the model, so it cannot reach another's),
 * the method is checked against the target type's AI messages (methods
 * whose callableBy includes "ai"), and `args` against that method's declared
 * parameters. Each refusal settles the call with an error saying what was
 * wrong and what would have worked. The method is called with (args,
 * toolCall); what it answers is the result (undefined is null), unless it
 * settled the call itself, or it is declared externally completed and
 * answered nothing: a person settles that call later.
 *
 * Options declared on a message method (timing, blocking, silent,
 * externally completed) apply to its call; the verb's apply otherwise
 * (SvToolCall.optionMethod).
 *
 *     async sendObjectMessage (toolCall) { // the verb, on an assistant's root
 *         await SvObjectMessageDispatcher.clone().setRoot(this)
 *             .setExposedClasses(this.objectMessageExposedClasses())
 *             .asyncDispatch(toolCall);
 *     }
 */
(class SvObjectMessageDispatcher extends ProtoClass {

    initPrototypeSlots () {
        {
            // the node whose subtree targets are found in (it can be a target itself)
            const slot = this.newSlot("root", null);
            slot.setSlotType("Object");
            slot.setAllowsNullValue(true);
        }
        {
            // the types whose messages are advertised; named in errors that point the AI at the right type
            const slot = this.newSlot("exposedClasses", null);
            slot.setSlotType("Array");
            slot.setAllowsNullValue(true);
        }
    }

    init () {
        super.init();
        this.setExposedClasses([]);
        return this;
    }

    // --- a type's messages ---

    /**
     * @description The AI messages instances of a class answer: methods,
     * along its prototype chain, whose callableBy includes "ai". An override
     * that is not declared again is not a message.
     * @param {Function} aClass
     * @returns {Array<String>}
     * @category Protocol
     */
    static messageMethodNamesOf (aClass) {
        const names = [];
        const seen = new Set();
        for (let proto = aClass.prototype; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
            Object.getOwnPropertyNames(proto).forEach((name) => {
                if (!seen.has(name)) {
                    seen.add(name);
                    if (this.isMessageMethod(this.methodOf(aClass, name))) {
                        names.push(name);
                    }
                }
            });
        }
        return names;
    }

    /**
     * @description The function a class answers for a name, read without
     * running a getter; null when it is not a plain method.
     * @param {Function} aClass
     * @param {String} name
     * @returns {Function|null}
     * @category Protocol
     */
    static methodOf (aClass, name) {
        for (let proto = aClass.prototype; proto; proto = Object.getPrototypeOf(proto)) {
            const descriptor = Object.getOwnPropertyDescriptor(proto, name);
            if (descriptor) {
                return Type.isFunction(descriptor.value) ? descriptor.value : null;
            }
        }
        return null;
    }

    static isMessageMethod (aFunction) {
        return Type.isFunction(aFunction) && aFunction.isAiMessage();
    }

    // --- resolving a call ---

    targetWithId (jsonId) {
        const root = this.root();
        if (!Type.isString(jsonId) || jsonId.length === 0) {
            return null;
        }
        return (root.jsonId() === jsonId) ? root : root.descendantWithJsonId(jsonId);
    }

    /**
     * @description The message method a verb call names on its target, or
     * null when the call does not resolve to one (it is then refused when
     * dispatched). Used for the call's options before it runs.
     * @param {SvToolCall} toolCall
     * @returns {Function|null}
     * @category Resolving
     */
    messageMethodFor (toolCall) {
        const params = toolCall.parametersDict() || {};
        const message = params.message;
        const target = this.targetWithId(params.target);
        if (!target || !message || !Type.isString(message.method)) {
            return null;
        }
        const method = SvObjectMessageDispatcher.methodOf(target.thisClass(), message.method);
        return SvObjectMessageDispatcher.isMessageMethod(method) ? method : null;
    }

    // --- dispatching ---

    /**
     * @description Delivers the call's message, or settles the call with an
     * error saying why it could not be delivered.
     * @param {SvToolCall} toolCall
     * @returns {Promise}
     * @category Dispatching
     */
    async asyncDispatch (toolCall) {
        const params = toolCall.parametersDict() || {};
        const message = params.message;
        if (!Type.isDictionary(message) || !Type.isString(message.method)) {
            toolCall.invariantError({ field: "message", given: message, legal: "{ method: string, args?: object }" });
            return;
        }
        const target = this.targetWithId(params.target);
        if (!target) {
            toolCall.setCallError(this.noTargetError(params.target));
            return;
        }
        const refusal = this.methodRefusal(target, message.method) || this.argsRefusal(target, message);
        if (refusal) {
            toolCall.setCallError(refusal);
            return;
        }
        await this.asyncSend(target, message, toolCall);
    }

    /**
     * @description Calls the message and settles the call with its answer,
     * unless the method settled it. An answer of undefined is null, except
     * from a message declared externally completed, which a person settles
     * later (setIsExternallyCompletedTool).
     * @category Dispatching
     */
    async asyncSend (target, message, toolCall) {
        try {
            const value = await target[message.method](message.args || {}, toolCall);
            if (toolCall.isCompleted() || (value === undefined && toolCall.isExternallyCompletedTool())) {
                return;
            }
            toolCall.setCallResult(value === undefined ? null : value);
        } catch (error) {
            if (!toolCall.isCompleted()) {
                toolCall.setCallError(this.thrownError(target, message.method, Error.normalizeError(error)));
            }
        }
    }

    // --- refusals: each says what was sent, what is legal, and what to do ---

    describe (target) {
        return target.svType() + " '" + target.jsonId() + "'";
    }

    noTargetError (jsonId) {
        return new Error(this.invariantMessage({ field: "target", given: jsonId, legal: "the jsonId of an object under your root",
            hint: "use a jsonId from your latest state view (the standing view at the end of this request, or a recent peekClientState result)" }));
    }

    /**
     * @description The error for a method the target's type does not answer
     * as a message, or null. Lists the type's messages, with their
     * parameters, and names the exposed types that do answer it.
     * @returns {Error|null}
     * @category Refusals
     */
    methodRefusal (target, methodName) {
        const names = SvObjectMessageDispatcher.messageMethodNamesOf(target.thisClass());
        if (names.includes(methodName)) {
            return null;
        }
        const owners = this.exposedClasses().filter(aClass => SvObjectMessageDispatcher.messageMethodNamesOf(aClass).includes(methodName));
        const hint = owners.length
            ? "'" + methodName + "' is a message of " + owners.map(c => c.svType()).join(", ") + "; " + this.describe(target) + " is a " + target.svType() + ", so check the target"
            : "only the methods listed are messages of " + target.svType();
        const error = new Error(this.invariantMessage({ field: "message.method", given: methodName,
            legal: names.length ? names.join(", ") : "(" + target.svType() + " has no messages)", hint: hint }));
        error.extraMessage = this.protocolOf(target.thisClass());
        return error;
    }

    /**
     * @description The error for args that do not fit the method's declared
     * parameters, or null. Carries the parameters' schema.
     * @returns {Error|null}
     * @category Refusals
     */
    argsRefusal (target, message) {
        const args = (message.args === undefined) ? {} : message.args;
        const schema = this.argsSchemaOf(target[message.method]);
        const unknownRefusal = this.unknownArgsRefusal(target, message.method, args);
        if (unknownRefusal) {
            unknownRefusal.extraMessage = this.parametersNote(target, message.method, schema);
            return unknownRefusal;
        }
        const validator = new AjvValidator();
        validator.setJsonSchema(schema);
        if (validator.validate(args)) {
            return null;
        }
        const error = new Error(this.invariantMessage({ field: "message.args", given: args, legal: target.svType() + "." + message.method + "'s parameters",
            hint: "the args do not fit: " + validator.errorMessageForLLM() }));
        error.extraMessage = this.parametersNote(target, message.method, schema);
        return error;
    }

    /**
     * @description The error for args naming a parameter the method does not
     * declare (a misspelling, or another method's), or null. Names each one
     * and lists the declared parameters, an optional one marked "?".
     * Checked before the schema, whose own message does not name them.
     * @returns {Error|null}
     * @category Refusals
     */
    unknownArgsRefusal (target, methodName, args) {
        const method = target[methodName];
        const unknown = method.undeclaredParameterNames(args);
        if (unknown.length === 0) {
            return null;
        }
        const legal = method.parametersSignature() || "(" + methodName + " takes no args)";
        return new Error(this.invariantMessage({ field: "message.args", given: unknown.join(", "), legal: legal,
            hint: unknown.map(name => "'" + name + "'").join(", ") + (unknown.length === 1 ? " is not a parameter" : " are not parameters") + " of " + target.svType() + "." + methodName + "; check the spelling against the declared ones and resend" }));
    }

    parametersNote (target, methodName, schema) {
        return "The parameters of " + target.svType() + "." + methodName + ":\n" + JSON.stringify(schema, null, 2);
    }

    /**
     * @description The JSON schema a message's args must fit: each declared
     * parameter by its type, each one not declared optional present
     * (addOptionalParameter), and no others. A parameter typed by a class must be an object;
     * its inside is the method's to check, because a class's generated
     * schema describes a stored object (it requires a jsonId) and an
     * argument describes one by value (a layout to sketch, which the method
     * clamps and reports on).
     * @param {Function} method
     * @returns {Object}
     * @category Refusals
     */
    argsSchemaOf (method) {
        const properties = {};
        const params = method.parameters();
        Object.keys(params).forEach((name) => {
            properties[name] = this.argSchemaFor(params[name]);
        });
        return { type: "object", properties: properties, required: method.requiredParameterNames(), additionalProperties: false };
    }

    argSchemaFor (param) {
        const isJsonType = ["null", "array", "string", "object", "number", "integer", "boolean"].includes(param.type);
        if (isJsonType) {
            return { type: param.type, description: param.description };
        }
        return { type: "object", description: param.description + " (a " + param.type + ")" };
    }

    thrownError (target, methodName, error) {
        const prefixed = new Error(this.describe(target) + " refused " + methodName + ": " + error.message);
        prefixed.extraMessage = error.extraMessage;
        prefixed.stack = error.stack;
        return prefixed;
    }

    invariantMessage (spec) {
        return SvToolCall.prototype.invariantErrorMessage.call(null, spec);
    }

    // --- the prompt ---

    /**
     * @description One type's messages, a line each: name, description,
     * args (an optional one marked "?") and return types. Messages declared
     * on one of omittedClasses are left out (they are listed once, in that
     * class's own block: sharedMessageClasses).
     * @param {Function} aClass
     * @param {Array<Function>} [omittedClasses]
     * @returns {String}
     * @category Prompt
     */
    protocolOf (aClass, omittedClasses = []) {
        return "Targets of type \"" + aClass.svType() + "\":\n" + this.messageLinesOf(aClass, omittedClasses).join("\n");
    }

    messageLinesOf (aClass, omittedClasses = []) {
        return SvObjectMessageDispatcher.messageMethodNamesOf(aClass)
            .filter(name => !omittedClasses.includes(SvObjectMessageDispatcher.declaringClassOf(aClass, name)))
            .map(name => this.messageLine(SvObjectMessageDispatcher.methodOf(aClass, name), name));
    }

    messageLine (method, name) {
        const params = method.parameters();
        const keys = Object.keys(params);
        const args = keys.length ? "args: { " + keys.map(k => k + (method.isOptionalParameter(k) ? "?" : "") + " (" + params[k].type + "): " + params[k].description).join(", ") + " }" : "no args";
        const returns = method.returnTypes() ? method.returnTypes().join("|") : "object";
        return "- \"" + name + "\" — " + method.description() + " [" + args + "; returns " + returns + "]";
    }

    /**
     * @description The class whose prototype defines a method a class
     * answers (a category's methods are its base class's).
     * @param {Function} aClass
     * @param {String} name
     * @returns {Function|null}
     * @category Prompt
     */
    static declaringClassOf (aClass, name) {
        for (let proto = aClass.prototype; proto; proto = Object.getPrototypeOf(proto)) {
            if (Object.hasOwn(proto, name)) {
                return proto.constructor;
            }
        }
        return null;
    }

    /**
     * @description The classes, not exposed themselves, that declare a
     * message two or more exposed types inherit (a framework base's generic
     * message, such as SvJsonGroup's adjust). Each is listed once, in its
     * own block, rather than repeated under every type.
     * @returns {Array<Function>}
     * @category Prompt
     */
    sharedMessageClasses () {
        const exposed = this.exposedClasses();
        const counts = new Map();
        exposed.forEach(aClass => this.inheritedMessageClassesOf(aClass).forEach((d) => {
            counts.set(d, (counts.get(d) || 0) + 1);
        }));
        return Array.from(counts.keys()).filter(d => counts.get(d) >= 2 && !exposed.includes(d));
    }

    inheritedMessageClassesOf (aClass) {
        const names = SvObjectMessageDispatcher.messageMethodNamesOf(aClass);
        return new Set(names.map(name => SvObjectMessageDispatcher.declaringClassOf(aClass, name)).filter(d => d !== aClass));
    }

    sharedProtocolOf (aClass) {
        const kinds = this.exposedClasses().filter(c => c.isKindOf(aClass)).map(c => c.svType());
        return "Targets of type \"" + aClass.svType() + "\" or any type that extends it (" + kinds.join(", ")
            + ", and the objects inside them that are " + aClass.svType() + "s too):\n" + this.messageLinesOf(aClass).join("\n");
    }

    /**
     * @description The exposed types' messages, for the prompt; a shared
     * class's messages once, after them (sharedMessageClasses).
     * @returns {String}
     * @category Prompt
     */
    protocolsPrompt () {
        const shared = this.sharedMessageClasses();
        const typeBlocks = this.exposedClasses()
            .filter(aClass => this.messageLinesOf(aClass, shared).length > 0)
            .map(aClass => this.protocolOf(aClass, shared));
        return typeBlocks.concat(shared.map(aClass => this.sharedProtocolOf(aClass))).join("\n\n");
    }

}.initThisClass());
