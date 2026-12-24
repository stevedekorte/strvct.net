# AI Services

Framework architecture for multi-provider AI integration, streaming execution, tool calling, and model-first operability.

## Introduction & The Model-First AI Advantage

Strvct provides a comprehensive, multi-provider AI infrastructure built directly into the framework. Unlike traditional applications where AI integration requires writing bespoke API wrappers, per-screen tool specifications, and custom JSON serializers, Strvct's **Naked Objects** architecture makes the entire domain model **natively AI-operable** out of the box.

Because every domain class declares its properties as **slots** with metadata (`slotType`, `canEditInspection`, `isSubnodeField`), and its methods can be described the same way, the AI acts on the model through a small, constant surface rather than a tool per screen:

1. **Patches**: JSON Patch (RFC 6902) applied to a node (`applyJsonPatches`), validated by its slots, to set values in bulk.
2. **Object messages**: one verb that sends a message to an object, addressed by its `jsonId`, for anything the object should decide: a query it computes, an action whose rules it owns. See [Object Messages](#object-messages).

<svg viewBox="0 0 820 230" width="820" xmlns="http://www.w3.org/2000/svg">
  <style>
    text { font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 12px; fill: #111; }
    .b { font-weight: 600; }
    .dim { fill: #666; }
    .box { fill: none; stroke: #111; stroke-width: 1; }
    .fill { fill: #f0ede5; stroke: #111; stroke-width: 1; }
    .flow { stroke: #111; stroke-width: 1; fill: none; }
  </style>
  <defs>
    <marker id="aai" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="#111"/>
    </marker>
  </defs>

  <!-- Row 1: AI Agent (x: 25) -> Generic Tool Surface (x: 290) -->
  <rect class="box" x="25" y="20" width="240" height="50"/>
  <text x="40" y="38" class="b">AI Agent / LLM</text>
  <text x="40" y="56" class="dim">Generates JSON patches</text>

  <line class="flow" x1="265" y1="45" x2="290" y2="45" marker-end="url(#aai)"/>

  <rect class="fill" x="290" y="20" width="240" height="50"/>
  <text x="305" y="38" class="b">Generic Tool Surface</text>
  <text x="305" y="56" class="dim">patches &amp; object messages</text>

  <!-- Straight Down Flow to Annotation Bridge -->
  <line class="flow" x1="410" y1="70" x2="410" y2="95" marker-end="url(#aai)"/>

  <!-- Row 2: Strvct Annotation Bridge (x: 290) directly below Generic Tool Surface -->
  <rect class="fill" x="290" y="95" width="240" height="50"/>
  <text x="305" y="113" class="b">Strvct Annotation Bridge</text>
  <text x="305" y="131" class="dim">Slot metadata annotations</text>

  <!-- Flow to Bottom Row (3 Columns) -->
  <line class="flow" x1="410" y1="145" x2="410" y2="158"/>
  <line class="flow" x1="145" y1="158" x2="675" y2="158"/>

  <line class="flow" x1="145" y1="158" x2="145" y2="170" marker-end="url(#aai)"/>
  <line class="flow" x1="410" y1="158" x2="410" y2="170" marker-end="url(#aai)"/>
  <line class="flow" x1="675" y1="158" x2="675" y2="170" marker-end="url(#aai)"/>

  <!-- Row 3: 3 Uniform Boxes (x: 25, 290, 555) -->
  <rect class="box" x="25" y="170" width="240" height="50"/>
  <text x="40" y="188" class="b">UI Tile Updates</text>
  <text x="40" y="206" class="dim">Live view renders</text>

  <rect class="box" x="290" y="170" width="240" height="50"/>
  <text x="305" y="188" class="b">IndexedDB Pool</text>
  <text x="305" y="206" class="dim">Local persistence</text>

  <rect class="box" x="555" y="170" width="240" height="50"/>
  <text x="570" y="188" class="b">Sync Scheduler</text>
  <text x="570" y="206" class="dim">Deferred notifications</text>
</svg>

The tools stay the same whether an application has 5 domain classes or 500; what grows is each type's list of messages, generated from its methods. A refused patch or message is answered with what was wrong, so the model can correct it in its next call.

---

## Service & Request Factory Architecture

AI providers are implemented as paired service and request singletons inheriting from base infrastructure classes:

- **`SvAiService`**: High-level provider service singleton (e.g., `SvAnthropicService`, `SvGeminiService`, `SvOpenAiService`). Manages authentication, endpoint resolution, and model capability registries.
- **`SvAiRequest`**: Low-level HTTP request wrapper handling message formatting, custom headers, and streaming chunk parsing.

<svg viewBox="0 0 820 170" width="820" xmlns="http://www.w3.org/2000/svg">
  <style>
    text { font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 12px; fill: #111; }
    .b { font-weight: 600; }
    .dim { fill: #666; }
    .box { fill: none; stroke: #111; stroke-width: 1; }
    .fill { fill: #f0ede5; stroke: #111; stroke-width: 1; }
    .flow { stroke: #111; stroke-width: 1; fill: none; }
  </style>
  <defs>
    <marker id="asv" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="#111"/>
    </marker>
  </defs>

  <rect class="fill" x="290" y="20" width="240" height="50"/>
  <text x="305" y="40" class="b">SvAiService</text>
  <text x="305" y="58" class="dim">Base Provider Service</text>

  <line class="flow" x1="410" y1="70" x2="410" y2="85"/>
  <line class="flow" x1="145" y1="85" x2="675" y2="85"/>

  <line class="flow" x1="145" y1="85" x2="145" y2="100" marker-end="url(#asv)"/>
  <line class="flow" x1="410" y1="85" x2="410" y2="100" marker-end="url(#asv)"/>
  <line class="flow" x1="675" y1="85" x2="675" y2="100" marker-end="url(#asv)"/>

  <rect class="box" x="25" y="100" width="240" height="50"/>
  <text x="40" y="120" class="b">SvAnthropicService</text>
  <text x="40" y="138" class="dim">Pairs with SvAnthropicRequest</text>

  <rect class="box" x="290" y="100" width="240" height="50"/>
  <text x="305" y="120" class="b">SvGeminiService</text>
  <text x="305" y="138" class="dim">Pairs with SvGeminiRequest</text>

  <rect class="box" x="555" y="100" width="240" height="50"/>
  <text x="570" y="120" class="b">SvOpenAiService</text>
  <text x="570" y="138" class="dim">Pairs with SvOpenAiRequest</text>
</svg>

### Automatic Factory Resolution

`SvAiService` resolves its paired request class dynamically using naming conventions (`SvGeminiService` automatically pairs with `SvGeminiRequest`). Adding a new AI provider requires implementing the service and request subclass without registering explicit factory hooks.

### Authentication & Token Flow

Authentication is resolved via `apiKeyOrUserAuthToken()`:
1. First checks `SvCredentialManager` for a Firebase bearer token (for production apps proxying requests through Firebase Cloud Functions to protect secrets).
2. Falls back to a client-stored API key (for local development or direct user API key entry).

---

## AI Model Registry (`SvAiChatModel`)

`SvAiChatModel` represents a specific LLM model instance (e.g., `claude-3-5-sonnet`, `gemini-1.5-pro`, `gpt-4o`). Each model definition includes:

- `modelName`: Standard provider model identifier string.
- `inputTokenLimit` / `outputTokenLimit`: Context window limits.
- Capability flags: `supportsTemperature`, `supportsTopP`.

The global `SvServices` node provides helper methods to query models across all registered providers:

```javascript
const models = SvServices.shared().chatModels();
const model  = SvServices.shared().chatModelWithName("claude-3-5-sonnet");
```

---

## Conversations & Messaging (`SvAiConversation` & `SvAiMessage`)

`SvAiConversation` manages conversational state, token counts, system prompts, tool call history, and active LLM chat requests.

- **`SvAiMessage`**: Extends standard conversation messages with role designations (`system`, `user`, `assistant`).
- **Role Mapping**: Provider services map generic role names to provider-specific conventions automatically (e.g., mapping `assistant` to `model` for Gemini APIs).

---

## The Assistant ToolKit & Function Execution

Structured tool calling is coordinated by `SvAssistantToolKit`:

<svg viewBox="0 0 820 170" width="820" xmlns="http://www.w3.org/2000/svg">
  <style>
    text { font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 12px; fill: #111; }
    .b { font-weight: 600; }
    .dim { fill: #666; }
    .box { fill: none; stroke: #111; stroke-width: 1; }
    .fill { fill: #f0ede5; stroke: #111; stroke-width: 1; }
    .flow { stroke: #111; stroke-width: 1; fill: none; }
  </style>
  <defs>
    <marker id="atk" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M0,0 L10,5 L0,10 z" fill="#111"/>
    </marker>
  </defs>

  <!-- Row 1: 2 Boxes (w: 240, h: 50) -->
  <rect class="box" x="140" y="20" width="240" height="50"/>
  <text x="155" y="38" class="b">AI Response Stream</text>
  <text x="155" y="56" class="dim">&lt;tool-call&gt; { "toolName": … }</text>

  <line class="flow" x1="380" y1="45" x2="440" y2="45" marker-end="url(#atk)"/>

  <rect class="fill" x="440" y="20" width="240" height="50"/>
  <text x="455" y="38" class="b">SvAssistantToolKit</text>
  <text x="455" y="56" class="dim">Function Dispatcher</text>

  <!-- Flow to Row 2 -->
  <line class="flow" x1="560" y1="70" x2="560" y2="85"/>
  <line class="flow" x1="260" y1="85" x2="560" y2="85"/>

  <line class="flow" x1="260" y1="85" x2="260" y2="100" marker-end="url(#atk)"/>
  <line class="flow" x1="560" y1="85" x2="560" y2="100" marker-end="url(#atk)"/>

  <!-- Row 2: 2 Boxes (w: 240, h: 50) -->
  <rect class="box" x="140" y="100" width="240" height="50"/>
  <text x="155" y="120" class="b">Streaming Execution</text>
  <text x="155" y="138" class="dim">Triggers audio &amp; FX inline</text>

  <rect class="box" x="440" y="100" width="240" height="50"/>
  <text x="455" y="120" class="b">Completion State Patch</text>
  <text x="455" y="138" class="dim">Mutates live domain nodes</text>
</svg>

### 1. Declaring a tool

A method on a node becomes a tool with `setIsToolable(true)`, described on the method itself (`Function_ideal.js`):

```javascript
initPrototypeToolSlots () {
    const tool = this.methodNamed("rollRequest");
    tool.setDescription("Asks the player to roll dice for a check.");
    tool.addParameter("notation", "string", "Dice notation, like 2d6+3");
    tool.setReturnTypes(["object"]);
    tool.setIsToolable(true);
    tool.setIsSilentSuccess(false); // send the result back to the AI
}
```

A parameter's type is a JSON Schema primitive (`"string"`, `"number"`, `"integer"`, `"boolean"`, `"object"`, `"array"`, `"null"`) or the name of a class, whose JSON schema is referenced. `addParameterWithNameAndDict` takes a raw schema. A parameter is required unless declared with `addOptionalParameter` (or `"optional": true` in a raw dict); the tool's definition lists the required ones, and allows no others. The owner registers its tools with its conversation's toolkit: `toolDefinitions().addToolsForInstance(this)`.

The options, and what each is when not set:

| Option | Default |
|---|---|
| `setToolTiming("stream" \| "completion")` | `"completion"`: runs once the reply is complete. `"stream"` runs as soon as the call is read (sounds, music). |
| `setIsBlockingTool(bool)` | `true`: results, and the user's next turn, wait for it to settle. |
| `setIsExternallyCompletedTool(bool)` | `false`: a blocking call still running after 60 seconds is timed out. `true` for calls a person settles (a dice roll). |
| `setIsSilentSuccess(bool)` | `true`: a success sends the AI nothing. |
| `setIsSilentError(bool)` | `false`: an error is sent to the AI. |
| `setResultRetentionPolicy(string)` | `"keep"`. `"recent-responses:N"` strips the result from the history after N replies; `"outcome-only"` never sends the payload. |
| `setResultReminderMethodName(name)` | None. Names a method whose non-empty answer rides back with a success as a reminder. |

### 2. A call, from the reply to the result

The model writes a call in its reply as a `<tool-call>` tag holding JSON:

```
<tool-call>
{ "toolName": "rollRequest", "callId": "call_1", "parameters": { "notation": "1d20+5" } }
</tool-call>
```

`SvAiParsedResponseMessage` finds the tag as the reply streams and hands it to the toolkit, which makes an `SvToolCall`. The call's JSON is repaired if it can be, then checked against the tool's schema: a call that leaves out a required parameter is refused, and so is one naming a parameter the tool does not declare, by name, with the declared ones listed (an optional one marked `?`). A refused call does not run. The method is called with the `SvToolCall`, and it settles the call with `setCallResult(json)` or `setCallError(error)`, now or later. A synchronous method runs inside its node's pool transaction when `SvTransactionContext.toolCallsUseTransactions()` is on, so a throw rolls back what it changed.

When the reply is complete and no blocking call is still running, the results that are not silent go back to the AI together, as one invisible user message, `<tool-call-results>`, which asks for the next reply. Runtime event reports (errors with no call to own them, changes the user made) ride in the same message.

Two guards stop loops. A result over the conversation's `maxToolResultChars()` (64,000 characters by default) fails its call and tells the AI to ask for less. A failure sent back three times in a row is sent with a note not to retry, and not sent a fourth time.

### 3. What the toolkit asks of its conversation

`SvToolKitConversationProtocol`, which `SvConversation` conforms to with defaults:

- `shouldProcessToolCalls()`: false for a mirror of a conversation run elsewhere (a multiplayer guest), so its calls never run twice.
- `onToolCallGateSettled(didSendMessage)`: the send gate finished a pass; the only signal that silent tool work is done.
- `toolResultsNote()`: a note added to every results message, or null.
- `maxToolResultChars()`: the result size limit above.

## Object Messages

The recommended way for the AI to act on the model. An object message is a method of a model object, sent by the AI to that object. Traditional tools still work, and suit what belongs to no object in the model.

### Declaring a message

A method becomes a message by including `"ai"` among the roles that may call it, and is described like a tool:

```javascript
initPrototype () {
    const m = this.methodNamed("transfer");
    m.setDescription("Moves this item into another container.");
    m.addParameter("toContainerId", "string", "The destination's jsonId.");
    m.setReturnTypes(["object"]);
    m.setCallableBy(["ai"]);
}

transfer (args, toolCall) {
    // ...check the destination, move the item...
    return { moved: true };   // the result; or throw to refuse
}
```

`callableBy` is also how a method is offered to other players in a multiplayer session (`"owner"`, `"anyClient"`, ...), so one declaration says who may send it. A message takes `(args, toolCall)` and answers its result; an answer of `undefined` is `null`. An override must be declared again to stay a message.

### Sending one

The AI sends messages through one tool, the object-message verb, declared on an assistant's root node with `setIsObjectMessageVerb(true)`. Its call is an ordinary tool call:

```
<tool-call>
{ "toolName": "sendObjectMessage", "callId": "call_7",
  "parameters": { "target": "bDdXuJzq62", "message": { "method": "transfer", "args": { "toContainerId": "x1" } } } }
</tool-call>
```

The verb's method hands the call to `SvObjectMessageDispatcher`, which finds the target by its `jsonId` within the root (an assistant cannot address what is outside its own part of the model), checks the method is one of the target type's messages and that `args` fit its declared parameters, calls it, and settles the call with the answer. The root says which types it advertises (`setExposedClasses`); `protocolsPrompt()` renders their messages for the prompt, one line each.

Each refusal settles the call with an error the AI can act on: no object with that `jsonId`; a method that is not one of the type's messages (listing the type's messages, with their args, and naming the type that has the method when it is another's); `args` that do not fit (with the method's parameter schema; every declared parameter is required unless declared with `addOptionalParameter`, or `"optional": true` in a raw dict, and the prompt marks an optional one with `?`; an argument the method does not declare is refused by name, with the declared ones listed; a parameter typed by a class must be an object, and its inside is the method's to check, since an argument describes an object by value); or the method's own refusal, prefixed with the object and the method.

### A message every JSON group answers: `adjust`

`SvJsonGroup_adjust` gives every `SvJsonGroup` one message, `adjust({ field, by })`: add `by` to a number field, kept within the field's limits. `field` is the field's name on the target, or a slash-separated path to it from the target (`combat/stats/hitPoints/currentHitPoints`). The answer has `before`, `after`, `applied` and `unapplied` (the part a limit refused), with facts naming the limit.

It knows no rules, only arithmetic and the limits the slot declares: `setMinimum`, `setMaximum`, and `setMaximumSlotName("maxPoints")`, a maximum read from a sibling slot's current value (`Slot.numberBoundsOn(instance)`). What a change means, and the order changes apply in, belong to the caller, for an AI its prompt. Over a patch, the change is relative, so an edit made since the AI last read the value is kept, and the AI learns what a limit refused. The write is a JSON patch, so it is checked, joins the call's transaction and reaches other players like one, and it reaches exactly the fields a patch can: number slots in the JSON schema.

A message that two or more advertised types inherit from a class that is not advertised itself (as every JSON group inherits `adjust`) is listed once by `protocolsPrompt()`, in a block for that class, rather than under each type.

### Options

The tool options (timing, blocking, silent success or error, externally completed) may be declared on a message method; its call then follows them. A message that declares none follows its verb. A message declared externally completed that answers nothing is left for a person to settle, like a tool waiting on a dice roll.

### Messages or tools

Prefer a message when the action is on a model object: a query the object computes (an armor class), an action whose rules it owns (opening a door it may refuse to open), an effect composed from its own state (its portrait). Use a tool for what belongs to no object in the model: the assistant's own controls (continue, present choices), the outside world (a web search), and bulk state (patches, reading the state).

---

## Incremental Streaming Response Parser (`SvAiParsedResponseMessage`)

AI responses arrive as continuous token streams. `SvAiParsedResponseMessage` parses structured XML tags incrementally during streaming without waiting for full response completion:

- `<tool-call>`: Extracted and dispatched immediately to `SvAssistantToolKit`.
- `<narration>`: Extracted and routed directly to the TTS voice audio queue for zero-latency speech synthesis.
- `<thought>` / `<quote>` / `<sentence>`: Extracted for structured UI display in chat message views.

---

## Modular Prompt Composition (`SvAiPromptComposer`)

`SvAiPromptComposer` builds complex system prompts dynamically using modular text template files without manual string concatenation in JavaScript:

```
[ Template File: SystemPrompt.txt ]
"System rules: {{file$Rules.txt}}
 Current Character: {{$characterSummary}}
 Available Actions: {{$tableOfContents}}"
```

### Supported Substitution Directives:
1. `{{file$Path/ToFile.txt}}`: Recursively embeds the contents of a secondary prompt template file.
2. `{{$methodName}}`: Executes a getter method on the target domain object and inserts the string result.
3. `{{$tableOfContents}}`: Generates a structured table of contents from headings in the prompt document.

---

## Provider Support Matrix

| Service Class | Provider | Key Capabilities & Models |
|---|---|---|
| `SvAnthropicService` | Anthropic | Claude 3.5 Sonnet, Claude 3 Opus, native tool use |
| `SvGeminiService` | Google | Gemini 1.5 Pro/Flash, text-to-video, multimodal inputs |
| `SvOpenAiService` | OpenAI | GPT-4o, DALL-E 3 image generation, TTS voice synthesis |
| `SvGroqService` | Groq | Ultra-low-latency inference (OpenAI compatible) |
| `SvDeepSeekService` | DeepSeek | DeepSeek V3 / R1 reasoning models |
| `SvXaiService` | xAI | Grok 2 models (OpenAI compatible) |
| `SvImagineProService`| ImaginePro | Midjourney image generation via proxy API |

---

## Adding a New AI Provider

To add a new AI provider, implement two classes following naming conventions:

1. **Service Subclass (`SvNewProviderService.js`):**
   ```javascript
   (class SvNewProviderService extends SvAiService {
       modelsJson () {
           return [
               { name: "new-model-v1", inputTokenLimit: 128000, outputTokenLimit: 4096 }
           ];
       }
   }.initThisClass());
   ```

2. **Request Subclass (`SvNewProviderRequest.js`):**
   ```javascript
   (class SvNewProviderRequest extends SvAiRequest {
       buildBody () {
           // Format message payload for API endpoint
       }
       readDataChunk (chunk) {
           // Parse streaming SSE chunks
       }
   }.initThisClass());
   ```

3. **Slot Registration:** Declare the new service slot in `Services.initPrototypeSlots()`. The service/request factory automatically binds `SvNewProviderService` to `SvNewProviderRequest`.
