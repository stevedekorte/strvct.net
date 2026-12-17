"use strict";

/**
* @module library.services.AiServiceKit.Tools.Definitions
* @class SvToolDefinitions
* @extends SvSummaryNode
* @classdesc A collection of SvToolDefinition instances.
*/

(class SvToolDefinitions extends SvSummaryNode {
    /*
   * Initializes the prototype slots.
   * @category Initialization
   */
    initPrototypeSlots () {

        {
            const slot = this.newSlot("toolTargetInstances", null); // is a Set of instances that have tools defined for them
            slot.setFinalInitProto(Set);
            slot.setShouldJsonArchive(true);
            slot.setCanEditInspection(false);
        }
    }

    initPrototype () {
        this.setCanDelete(false);
        this.setShouldStore(false);
        this.setShouldStoreSubnodes(false);
        this.setSubnodeClasses([SvToolDefinition]);

        this.setSummaryFormat("{value}");
        this.setHasNewlineAfterSummary(true);
        this.setNodeCanReorderSubnodes(false);
        this.setNoteIsSubnodeCount(true);
    }

    finalInit () {
        super.finalInit();
        this.setTitle("Tool Definitions");
        this.setNoteIsSubnodeCount(true);
        this.setNoteIconName(null);
    }

    addToolsForInstance (instance) {
    // we use this to add tools for other instances besides ourselves. e.g. the Session, Campaign, or Character

        //const ownerPath = this.ownershipChainPathString();
        //console.log("\n assistant at '" + ownerPath + "' adding tools for " + instance.svTypeId() + " '" + instance.title() + "'");

        if (this.toolTargetInstances().has(instance)) {
            const errorMessage = "Tool definitions already added for instance: " + instance.svType();
            this.logDebug(errorMessage);

            //throw new Error(errorMessage);
            return this;
        }

        this.toolTargetInstances().add(instance);

        //console.log(this.svTypeId() + " addToolsForInstance(" + instance.svTypeId() + "):");
        const methodSet = instance.getInheritedToolMethodSet();
        for (const method of methodSet) {
        //console.log("  -- adding tool '" + method.name + "'");
            //console.log(instance.svType() + " " + method.name + " isToolable: " + method.isToolable());
            assert(!this.toolDefinitionWithName(method.name), "tool definition already exists for " + method.name);
            //if (!this.toolDefinitionWithName(method.name)) {
            const toolDef = SvToolDefinition.clone();
            //console.log(" - tool: " + method.name);
            toolDef.setToolTarget(instance);
            toolDef.setName(method.name);
            toolDef.updateJsonSchemaString();
            this.addTool(toolDef);
            //}
        }

        if (this.subnodeCount() === 0) {
            console.warn("no tools found for instance: " + instance.svTypeId());
        }
        //console.log("--- " + instance.svTypeId() + " tools ---");
        //console.log(this.description() + "\n");

        return this;
    }

    addTool (toolDef) {
        this.addSubnode(toolDef);
        return this;
    }

    toolDefinitionWithName (name) {
        return this.toolDefinitions().find(toolDef => toolDef.name() === name);
    }

    toolSpecPrompt () {
        const parts = [];
        parts.push(`

Notes: The tool definitions below describe the available tools and their behaviors. Each definition includes:
 - "parameters": The schema for what you should send in your tool call (this is what goes in your tool call's "parameters" field). Send every parameter in its "required" list; the others may be left out. A call that leaves out a required parameter, or names one the schema does not list, is refused without running.
 - "returns": A JSON Schema describing what the tool sends back in its result's "result" field (for your reference only)
 - "isSilentSuccess": Whether the tool sends a result on success (for your reference only)
 - "isSilentError": Whether the tool sends a result on error (for your reference only)

**Important**: When making a tool call, you only use the "parameters" schema. The other properties (returns, isSilentSuccess, etc.) are documentation to help you understand the tool's behavior - they are NOT part of your actual tool call.

Every tool's call and result have the same envelope:
 - call: { "callId": "call_N", "toolName": <the tool's name>, "parameters": <its "parameters"> }
 - result: { "callId": <the call's id>, "toolName": <the tool's name>, "status": "success" | "failure", "result": <its "returns">, "error": <a message, on failure>, "warning": <a note about the call, if any>, "reminder": <an advisory action to take now if it applies, if any> }

### List of Tools

The following tools are available for you to use (compact JSON):
`);
        parts.push("<tools>\n" + JSON.stableStringify(this.toolSpecsJson()) + "\n</tools>"); // compact: indentation was a quarter of the list's size


        parts.push(`
        
### How to Use These Definitions

When making a tool call, use only the "parameters" schema from the definition. For example, for a hypothetical tool named "addNote" (it is not in your list) whose "parameters" schema has one property, "note", described by #/definitions/Note:

Tool call structure:
{
  "callId": "call_X",
  "toolName": "addNote",
  "parameters": {
    "note": { /* an object matching #/definitions/Note */ }
  }
}
`);
        return parts.join("\n\n");
    }

    toolSpecsJson () {
        const refSet = new Set();
        const tools = this.toolDefinitions().map(toolDef => toolDef.toolJsonDescription(refSet));
        /*
    const types = refSet.map(type => type.jsonSchemaRef());
    const json = {
      "tools": tools,
      "types": types
    };
    return json;
    */
        return tools;
    }

    toolDefinitions () {
        return this.subnodes();
    }

    classesReferencedByToolTypes () {
        const refSet = new Set();
        this.toolDefinitions().map(toolDef => toolDef.toolJsonDescription(refSet));
        return refSet;
    }

    description () {
        return this.subnodes().map(toolDef => toolDef.description()).join("\n");
    }

}.initThisClass());
