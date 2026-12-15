"use strict";

/** * @module library.ideal
 */

/**
 * @class Function_ideal
 * @extends Function
 * @description Some extra methods for the Javascript Function primitive
 */


Function.isKindOf = function (superclass) {
    if (typeof superclass !== "function") {
        return false;
    }

    let proto = this.prototype;
    while (proto) {
        if (proto === superclass.prototype) {
            return true;
        }
        proto = Object.getPrototypeOf(proto);
    }
    return false;
};

Function.prototype.isKindOf = function (superclass) {
    if (typeof superclass !== "function") return false;
    let proto = this.prototype;
    while (proto) {
        if (proto === superclass.prototype) return true;
        proto = Object.getPrototypeOf(proto);
    }
    return false;
};


Function.prototype.setMetaProperty = function (key, value) {
    /* notes:
        - common keys:
            - "parameters" (dictionary of parameter names and their JSON Schema
            - "returnType"
            - "description"
            - "examples"
            - "seeAlso"
            - "since"
            - "deprecated" (true/false)
            - "throws" (array of error objects in JSON Schema format)
    */
    this._meta ??= {};
    this._meta[key] = value;
    return this;
};

Function.prototype.getMetaProperty = function (key) {
    return this._meta?.[key];
};

// Whether the key was declared on this function (a default answered by a
// getter is not a declaration). Used where one method's declared options
// override another's: an object message's over its verb's.
Function.prototype.hasMetaProperty = function (key) {
    return this._meta !== undefined && Object.hasOwn(this._meta, key);
};

// name

Function.prototype.assistantToolName = function () {
    return this.name;
};

// description

Function.prototype.setDescription = function (description) {
    this.setMetaProperty("description", description);
    return this;
};

Function.prototype.description = function () {
    return this.getMetaProperty("description");
};

// parameters

Function.prototype.setParameters = function (dict) {
    this.setMetaProperty("parameters", dict);
    return this;
};

Function.prototype.parameters = function () {
    const parameters = this.getMetaProperty("parameters");
    if (!parameters) {
        this.setParameters({});
    }
    return this.getMetaProperty("parameters");
};

// add parameter

Function.prototype.addParameterWithNameAndDict = function (name, dict) {
    assert(name, "Name is required");
    assert(dict, "Dict is required");

    this.parameters()[name] = dict;
    return this;
};

Function.prototype.addParameter = function (name, type, description) {
    assert(name, "Name is required");
    assert(type, "Type is required");
    assert(description, "Description is required");

    // Ensure type is a string, not a function
    if (typeof type === "function") {
        console.error("WARNING: addParameter received a function for type parameter:", type);
        console.error("Parameter name:", name);
        console.error("Function name:", this.name);
        throw new Error("addParameter received a function for type parameter: " + type);
        // Try to get the name of the function/class
        //type = type.name || type.toString();
    }

    if (!name.isCapitalized()) {
        assert(description, "Description is required");
    }

    // JSON-schema primitive type names are lowercase; a capitalized variant
    // ("String", "Object") slips through here and crashes SCHEMA GENERATION
    // at request time — far from the mistake. Normalize case for primitives
    // at definition time (class-named types like "JsonPatchRequest" pass
    // through untouched). This trap has now been hit three times.
    const primitives = ["string", "number", "boolean", "object", "array", "null", "integer"];
    const lower = String(type).toLowerCase();
    if (primitives.includes(lower)) {
        type = lower;
    }

    this.parameters()[name] = {
        "type": type,
        "description": description // description will not be used if the type is a class (and not a basic JSON type)
    };

    return this;
};

/**
 * @description Declares a parameter a caller may leave out. Parameters are
 * required unless declared this way; an object message whose args leave out
 * a required one is refused before the method runs (SvObjectMessageDispatcher).
 * A raw dict (addParameterWithNameAndDict) says the same with "optional": true.
 */
Function.prototype.addOptionalParameter = function (name, type, description) {
    this.addParameter(name, type, description);
    this.parameters()[name].optional = true;
    return this;
};

Function.prototype.isOptionalParameter = function (name) {
    const param = this.parameters()[name];
    return Boolean(param && param.optional === true);
};

Function.prototype.requiredParameterNames = function () {
    return Object.keys(this.parameters()).filter(name => !this.isOptionalParameter(name));
};

Function.prototype.parametersCallDescription = function () {
    const parameters = this.parameters();
    let parts = [];
    Object.keys(parameters).map(key => {
        const param = parameters[key];
        parts.push(param.type + " " + key);
    });
    return "(" + parts.join(", ") + ")";
};

// return type

Function.prototype.setReturnTypes = function (types) {
    // Same primitive-case normalization as addParameter: capitalized JSON
    // primitive names ("Object") crash schema generation at request time.
    const primitives = ["string", "number", "boolean", "object", "array", "null", "integer"];
    if (Array.isArray(types)) {
        types = types.map((t) => {
            const lower = String(t).toLowerCase();
            return primitives.includes(lower) ? lower : t;
        });
    }
    this.setMetaProperty("returnTypes", types);
    return this;
};

Function.prototype.returnTypes = function () {
    return this.getMetaProperty("returnTypes");
};

// Tool Call Response Policy - how to handle the tool call response
// (silent success, silent error, or visible to user)

// silent success

Function.prototype.setIsSilentSuccess = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("isSilentSuccess", aBool);
    return this;
};

Function.prototype.isSilentSuccess = function () {
    return this.getMetaProperty("isSilentSuccess") !== false;
};

// silent error

Function.prototype.setIsSilentError = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("isSilentError", aBool);
    return this;
};

Function.prototype.isSilentError = function () {
    return this.getMetaProperty("isSilentError") === true;
};

// result reminder - name of a method (on the tool target) called with the
// tool call when a call succeeds; a non-empty string return is attached to
// the result as an advisory `reminder` (see SvToolResult). Declared as a
// method NAME (not a static string) so the note can depend on runtime
// state — e.g. "file your history now" only when there is an unfiled
// backlog and the call actually changed the view.

Function.prototype.setResultReminderMethodName = function (aName) {
    assert(Type.isString(aName));
    this.setMetaProperty("resultReminderMethodName", aName);
    return this;
};

Function.prototype.resultReminderMethodName = function () {
    const v = this.getMetaProperty("resultReminderMethodName");
    return v === undefined ? null : v;
};

// result retention policy - how long this tool's RESULTS stay in the
// AI-visible history (see SvAiConversation.onFilterJsonHistory):
//   "keep" (default)   - never stripped (events: rolls, images)
//   "keep-newest-only" - only the newest result survives, at any age
//                        (currently unused vocabulary — kept, see the
//                        SvAiConversation.onFilterJsonHistory doc)
//   "outcome-only"     - the payload never ships, newest included; the live
//                        view rides a never-stored request trailer instead
//                        (pinClientState — Plans/Client State Lens)
//   "recent-responses:N" - a result survives until N assistant responses
//                        follow it, then is stripped. Counted in assistant
//                        messages, not raw messages — the current delivery
//                        (no response after it yet) is never stripped.
// Stripped results have json.result replaced by resultRetentionNote (or a
// generic note); the tool CALL stays visible in the assistant text.

Function.prototype.setResultRetentionPolicy = function (aString) {
    assert(Type.isString(aString));
    assert(aString === "keep" || aString === "keep-newest-only" || aString === "outcome-only" || aString.startsWith("recent-responses:"),
        "invalid result retention policy '" + aString + "'");
    this.setMetaProperty("resultRetentionPolicy", aString);
    return this;
};

Function.prototype.resultRetentionPolicy = function () {
    const v = this.getMetaProperty("resultRetentionPolicy");
    return v === undefined ? "keep" : v;
};

Function.prototype.setResultRetentionNote = function (aString) {
    assert(Type.isString(aString));
    this.setMetaProperty("resultRetentionNote", aString);
    return this;
};

Function.prototype.resultRetentionNote = function () {
    const v = this.getMetaProperty("resultRetentionNote");
    return v === undefined ? null : v;
};

// json schema for tool call use

Function.prototype.jsonSchemaForParameter = function (parameter, refSet) {
    assert(refSet, "refSet is required");
    if (parameter.type.isCapitalized()) {
        const aClass = SvGlobals.globals()[parameter.type];

        return {
            "$ref": aClass.jsonSchemaRef(refSet)
        };
    }
    return {
        "type": parameter.type,
        "description": parameter.description
    };
};

Function.prototype.returnsJsonSchema = function (refSet) {
    assert(refSet, "refSet is required");

    const oneOf = [];

    this.returnTypes().forEach(type => {
        if (type.isCapitalized()) {
            const aClass = SvGlobals.globals()[type];
            assert(aClass, "returnsJsonSchema: return type '" + type + "' is Capitalized so it must name a global class, but none exists — use a lowercase JSON-schema primitive (\"object\", \"string\", ...) or a real class name");
            //refSet.add(aClass); // needed or added by jsonSchemaRef
            oneOf.push(aClass.jsonSchemaRef(refSet));
        } else {
            oneOf.push({
                "type": type
            });
        }
    });

    if (oneOf.length === 0) {
        return null;
    }

    if (oneOf.length === 1) {
        return oneOf[0];
    }

    return {
        "oneOf": oneOf
    };
};

/*

Example:
    {
        "toolName": "getWeather",
        "description": "Retrieve the current weather for a specific location.",
        "parameters": {
            "type": "object",
            "properties": {
                "location": {
                    "type": "string",
                    "description": "The city or place to get the weather for."
                },
                "unit": {
                    "type": "string",
                    "enum": ["celsius", "fahrenheit"],
                    "description": "Temperature unit to use for the result."
                }
            },
            "required": ["location"]
        },
        "returns": {
            "$ref": "#/components/schemas/Weather"
        }
    }
*/

Function.prototype.asRootJsonSchema = function asRootJsonSchema (definitionsOnly = false) {
    // NOTE: this uses a format of all definitions at the top level

    const refSet = new Set();
    /*
    // useful for debugging classes put in the refSet
    refSet._add = refSet.add;
    refSet.add = function (aClass) {
        if (!aClass.jsonSchemaDescription || aClass.jsonSchemaDescription() === null) {
            throw new Error("refSet.add(" + aClass.svType() + ") - jsonSchemaDescription is null");
        }
        if (!this.has(aClass)) {
            this._add(aClass);
            console.log("refSet.add(" + aClass.svType() + ") size ", this.size);
        }
    }
    */

    const json = {
        //"$id": this.svType(),
        "$id": this.assistantToolName(),
        "$schema": "http://json-schema.org/draft-07/schema#",
        "description": this.description()
    };

    if (definitionsOnly) {
        this.asJsonSchema(refSet); // we only do this to set the refSet to include all classes with this object references
        assert(this.asJsonSchema); // sanity check - we'll need this
        refSet.add(this); // now we add ourselve and we're ready to just share all the definitions
    } else {
        Object.assign(json, this.asJsonSchema(refSet)); // so schema is at top of dict
        refSet.delete(this); // don't include ourself in the definitions, as we're the root schema
    }

    if (refSet.size) {
        json.definitions = SvNode.jsonSchemaDefinitionsForRefSet.call(this, refSet);
        //console.log("Object.keys(json.definitions).length = ", Object.keys(json.definitions).length);
    }

    return json;
};

Function.prototype.asJsonSchema = function (refSet = new Set()) {
    const name = this.assistantToolName();

    assert(name, "Assistant tool name is required");

    const description = this.description();
    assert(description, "Assistant tool description is required");

    const paramsSchema = this.paramsSchema(refSet);

    // Return a proper JSON Schema for the tool call structure
    // The schema validates the actual tool call format expected
    // For parameters, we need to wrap the paramsSchema in a proper object schema
    const parametersObjectSchema = {
        "type": "object",
        "properties": paramsSchema,
        "additionalProperties": false
    };

    return {
        "type": "object",
        "description": description,
        "properties": {
            "toolName": {
                "type": "string",
                "const": name,
                "description": "The name of the tool to call"
            },
            "callId": {
                "type": "string",
                "description": "A unique identifier for the call"
            },
            "parameters": parametersObjectSchema
        },
        "required": ["toolName", "callId", "parameters"],
        "additionalProperties": false
    };
};

Function.prototype.paramsSchema = function (refSet) {
    assert(Type.isSet(refSet), "refSet is required");
    const parameters = this.parameters();
    assert(parameters, "Assistant tool parameters are required");

    // need to ref types to put them in refSet

    const paramsSchema = {
        type: "object",
        properties: {} // keys and $ref and description
    };

    const refTypeName = function (typeName, refSet) {
        assert(refSet);
        const aClass = SvGlobals.globals()[typeName];
        assert(aClass,  "missing referenced class '" + typeName + "'");
        return aClass.jsonSchemaRef(refSet);
    };

    // add parameter refs
    Object.keys(parameters).forEach(key => {
        const paramDict = parameters[key];
        const dict = {};
        paramsSchema.properties[key] = dict;
        // All JSON Schema primitive type names are inlined; anything else is
        // treated as a class reference. This list was previously missing
        // number/integer/boolean, so a tool parameter declared "number" fell
        // through to refTypeName and asserted "missing referenced class".
        const isJsonType = ["null", "array", "string", "object", "number", "integer", "boolean"].includes(paramDict.type);
        if (isJsonType) {
            dict["type"] = paramDict.type;
        } else {
            dict["$ref"] = refTypeName(paramDict.type, refSet);
        }
        dict.description = paramDict.description;
    });

    return paramsSchema;
};

// --- AI tools ---
// A method becomes a tool the AI may call with setIsToolable(true) and is
// described with setDescription / addParameter / setReturnTypes above. Its
// options, and what each is when not set:
//
//   setToolTiming("stream" | "completion")  "completion": run once the reply is
//                                           complete; "stream" runs as soon as
//                                           the call is read (sounds, music)
//   setIsBlockingTool(bool)                 true: results, and the player's next
//                                           turn, wait for it to settle
//   setIsExternallyCompletedTool(bool)      false: a blocking call still
//                                           "calling" after 60s is timed out;
//                                           true for calls a person settles
//   setIsSilentSuccess(bool)                true: a success sends the AI nothing
//   setIsSilentError(bool)                  false: an error is sent to the AI
//   setResultRetentionPolicy(string)        "keep" (above)
//   setResultReminderMethodName(string)     none (above)

Function.prototype.setIsToolable = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("isToolable", aBool);
    return this;
};

Function.prototype.isToolable = function () {
    return this.getMetaProperty("isToolable") === true;
};

// Is Blocking Tool - if true, the SvAssistantToolKit will wait for all blocking tool calls to complete before responding to the AI

Function.prototype.setIsBlockingTool = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("isBlockingTool", aBool);
    return this;
};

Function.prototype.isBlockingTool = function () {
    return this.getMetaProperty("isBlockingTool") !== false; // assume it's blocking as that is safer
};

// Externally Completed Tool - if true, the tool call is settled by an external/user
// action (e.g. a request that waits for the user to roll dice) rather than by the
// tool method itself. Such a call may legitimately sit in the "calling" state for an
// unbounded time, so SvToolCall's stuck-call watchdog must NOT auto-error it.
// Defaults to false (the tool is expected to settle itself promptly).

Function.prototype.setIsExternallyCompletedTool = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("isExternallyCompletedTool", aBool);
    return this;
};

Function.prototype.isExternallyCompletedTool = function () {
    return this.getMetaProperty("isExternallyCompletedTool") === true;
};

// Tool timing - when a call runs: "completion" (the default) once the reply
// that made it is complete, or "stream" as soon as the call is read from the
// streaming reply. (setCallsOnStreamTool / setCallsOnCompletionTool and an
// unbuilt "on narration" timing were replaced by this, 2026-12-14: the old
// setters ignored their argument, so setCallsOnStreamTool(false) set stream.)

Function.prototype.setToolTiming = function (timing) {
    assert(["stream", "completion"].includes(timing), "tool timing must be \"stream\" or \"completion\", not " + JSON.stringify(timing));
    this.setMetaProperty("toolTiming", timing);
    return this;
};

Function.prototype.toolTiming = function () {
    return this.getMetaProperty("toolTiming") || "completion";
};

Function.prototype.callsOnStreamTool = function () {
    return this.toolTiming() === "stream";
};

Function.prototype.callsOnCompletionTool = function () {
    return this.toolTiming() === "completion";
};

// --- Object-message primitive metadata ---
// Describes how a method may be invoked as a typed object-message
// (invokeObjectMethod) across a host/client boundary, independent of the
// AI tool-call metadata above. A method may carry both.

// callableBy — which roles may invoke this method as a message. Checked by the
// receiver's dispatcher to authorize the sender. "owner": the member who owns
// a document hosted by a process of its own (its host is not a member).

Function.prototype.setCallableBy = function (roles) {
    assert(Type.isArray(roles), "callableBy must be an array of role strings");
    const validRoles = ["host", "owningClient", "anyClient", "owner", "ai"];
    roles.forEach(role => assert(validRoles.includes(role), "Invalid callableBy role: " + role));
    this.setMetaProperty("callableBy", roles);
    return this;
};

Function.prototype.callableBy = function () {
    return this.getMetaProperty("callableBy") ?? [];
};

// An AI object message: a method the AI may send to its object, through the
// object-message verb (SvObjectMessageDispatcher), declared by including
// "ai" in callableBy. It is described like a tool (setDescription,
// addParameter, setReturnTypes), takes (args, toolCall) and answers its
// result. The tool options above (timing, blocking, silent, externally
// completed) apply to it when declared on it; otherwise the verb's apply.

Function.prototype.isAiMessage = function () {
    return this.callableBy().includes("ai");
};

// The object-message verb: a tool whose calls carry { target, message:
// { method, args } } and are dispatched to the target's AI message. Its
// calls take their options from the message method they resolve to.

Function.prototype.setIsObjectMessageVerb = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("isObjectMessageVerb", aBool);
    return this;
};

Function.prototype.isObjectMessageVerb = function () {
    return this.getMetaProperty("isObjectMessageVerb") === true;
};

// messageMode — how a successful invocation is replicated:
//   "localPresentation" — each peer runs it locally off replicated content (TTS, SFX); nothing broadcast
//   "sharedPure"        — applied as-is anywhere; one canonical mutation is broadcast to all
//   "sharedBehavioral"  — computed once by the action's owner; the resulting pure mutation is broadcast

Function.prototype.setMessageMode = function (mode) {
    const validModes = ["localPresentation", "sharedPure", "sharedBehavioral"];
    assert(validModes.includes(mode), "Invalid messageMode: " + mode);
    this.setMetaProperty("messageMode", mode);
    return this;
};

Function.prototype.messageMode = function () {
    return this.getMetaProperty("messageMode");
};

// canOccurOnClient — whether a client may execute this method locally (e.g. when
// walking tool-calls embedded in replicated content). Defensive guard: clients
// skip anything not flagged true, so behavioral / host-authoritative methods
// never run client-side.

Function.prototype.setCanOccurOnClient = function (aBool) {
    assert(Type.isBoolean(aBool));
    this.setMetaProperty("canOccurOnClient", aBool);
    return this;
};

Function.prototype.canOccurOnClient = function () {
    return this.getMetaProperty("canOccurOnClient") == true;
};


// --- JSON Schema Validation ---

