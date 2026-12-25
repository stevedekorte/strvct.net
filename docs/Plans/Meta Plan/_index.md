---
subtitle: The order to do the other plans in, why, and what should change in them first.
---
# Meta Plan

**As of:** 2026-12-15. Every plan page opens with a status line; this page orders them. Since 12-13: Records Server step 6 was merged and was in undreamedof.ai's production by 12-15; a singleton's `clone()` no longer re-initializes its shared instance (it had emptied `SvBlobPool`'s open database); and the AI tools were cleaned up and object messages moved into the framework (see [AI tools and object messages](#ai-tools-and-object-messages-done-2026-12-15) below). The 2026-11-23 steps are all built (only a VoiceOver listen is left); see [below](#done-the-2026-11-23-steps). Since then: [Calendar Views](../Calendar%20Views/) was proposed and built in full (2026-12-09 to 12-12); [Records Server](../Records%20Server/) was agreed (2026-12-01), and its steps 1 to 5 were built (2026-12-13); client transactions went on by default (2026-12-01); five framework plans moved here from the app's plans (2026-12-04: Table Arrangement, Navigation Feedback, Sv Companion View, Boot Loading View, Summary Format); and the last two hand-kept promises were converted (2026-12-13), one of them hiding a bug. The plans were checked against the code and history on 2026-12-13 for this update.

## Next Steps

Chosen 2026-12-13, in this order. The 2026-11-23 set is [below](#done-the-2026-11-23-steps), and the 2026-11-18 set (A to C) [after it](#done-the-2026-11-18-steps).

### 1. Records Server, steps 1 to 3 (done 2026-12-13)

[Records Server](../Records%20Server/) is agreed and is the largest gap between what strvct claims and what someone else can use: the client syncs records through a protocol that only undreamedof.ai's server speaks, and nothing outside the app says what a correct server is. Its first three steps make that true without touching production storage:

1. **The protocol page and `records-info`**: the protocol written down as it is, and a route that names its version and features.
2. **The conformance suite**, ported from the app's `recordsContract.test.js` and proved against the app's backings before anything is built on it.
3. **The core, the SQLite adapter, the dev authorizer, the HTTP server and the client's HTTP backend**, with a headless strvct test that opens, commits and reads a pool through them.

**All three were built on 2026-12-13.** The protocol is written down (Persistence/Records Protocol), and `records-info` is on both servers. The conformance suite passes on undreamedof.ai's Firestore and Spanner backings and on strvct's own SQLite server, over HTTP. A strvct object pool syncs through that server end to end. `node:sqlite` works on Node 22, with an "experimental" warning. Step 4, watch, followed the same day: `records-watch` streams versions over Server-Sent Events, and the client has pool-version sources for watching and for polling. Step 5, blobs, followed. The server stores blobs as files by their hash, with the same routes as undreamedof.ai's server, so `SvFsClient` works against it unchanged, and blob GC runs from the references commits record. Step 6, the Spanner extraction, followed on Steve's go. strvct's server has a Spanner storage, and undreamedof.ai's Spanner backing now runs on strvct's core, so production records go through one implementation. The conformance suite passes on SQLite, Spanner and the app's emulator-only Firestore backing.

### AI tools and object messages (done 2026-12-15)

Not one of the steps chosen on 12-13; Steve asked for it after the `SvBlobPool` fix. It is described in [AI Services](../../Services/AI%20Services/).

- **Cleanup** (2026-12-14). A tool's options are declared in one place on its method, each with a stated default (`setToolTiming("stream"|"completion")`, blocking, silent success or error, externally completed). A tool method may return its result. The toolkit's contract with its conversation is a protocol (`SvToolKitConversationProtocol`). The two loop guards share `SvRepeatGuard`. `SvToolCall` and `SvAssistantToolKit` were split into categories, and dead methods were removed. An unknown tool is refused with the list of tools instead of throwing, and a tool result's `extraMessage` reaches the AI again; it had been dropped since September 2025.
- **Object messages** (2026-12-14). An action on a model object is a message to that object. It is still a tool call, through the app's `sendObjectMessage` verb (`setIsObjectMessageVerb(true)`), with the call's schema checked as usual. A method is a message when its `callableBy` includes `"ai"`. `SvObjectMessageDispatcher` finds the target by `jsonId` under the assistant's root, checks the method and the args against the target type's declared messages, and settles the call. Each refusal says what was wrong and what would have worked. Options declared on a message method apply to its call.
- **Required arguments** (2026-12-15). A message's declared parameters are required unless declared with `addOptionalParameter`, so a missing one is refused, by name, before the method runs. Ordinary tools followed on 12-15, with Steve's go: a tool's parameters are required unless declared optional, its definition lists them, and a call that leaves one out, or names a parameter the tool does not declare, is refused before the method runs. Twelve app parameters and one framework parameter that tools may be sent without were declared optional; the app's `TestToolParameters` checks every tool.

The tests are `TestToolCallPipeline` (56 checks) in strvct, and the app's object-message tests, including a check that every parameter described as OPTIONAL is declared optional. A smoke test in the app passed on 2026-12-14, with calls injected through the real stream parser. The cleanup and object messages are in undreamedof.ai's production (main 9a00a3fb, by 12-15). The required arguments (main 6d80d93e) are on dev, where a playtest passed on 2026-12-15: a real GM at a server-hosted table sent 20 object messages of its own choosing (enterCharacters, ensureArtwork, layoutScene, spawn with its optional args left out, moveTo, transfer, advance), and all succeeded. Not yet sent by a real GM: the door messages, the character choice, and any refusal. Their production release waits on Steve.

### 2. Navigation Feedback: measure first

[Navigation Feedback](../Navigation%20Feedback/): a tap paints nothing until the next column is built, so a slow column looks like a dropped tap. The design is written; what is missing is a measurement of where the time goes, and the plan says the simplest fix is ruled out by deep navigation being synchronous. Measure the slow taps in the app first, then choose the fix. Every strvct app meets this. **The tool is built (2026-12-23):** load with `?navtiming=1` and tap; see [Measuring it](../Navigation%20Feedback/#measuring-it). The measurements in the app are next.

### 3. A VoiceOver listen (Steve)

The navigation announcements and the breadcrumbs' `aria-current` (2026-11-23) are checked in Chromium but not heard. It needs a person with a screen reader, so it is listed here to stay visible; see [Accessibility Testing & Tuning](../Accessibility%20Testing%20%26%20Tuning/#navigation-announcement-mechanism).

### Not next

- **Calendar Views in the app**: the scheduler that uses the pickers is Dean's, in undreamedof.ai. A second calendar waits for an app that needs one.
- **Table Arrangement**: the design is proposed with open questions, and its first use (a character's inventory) is the app's; take it up with that case.
- **The Contacts case study** can run any time as a gap-finder; the Example App walkthrough (2026-12-10) covers some of the same ground.
- As before: slot constraints where a wrong value is seen, promise-wrapped slots when a first user appears, the rest of compaction part D and the companion's hints when cases need them, and a review of compaction C and D whenever a reviewer is free.

## Done: the 2026-11-23 steps

All four were built on 2026-11-23, in this order.

### 1. Put back what the 2026-11-23 check found broken or stale — done (2026-11-23)

Small, and each is a fault a reader or a user can meet today. All done the same day: the breadcrumbs' `aria-current` (with `TestBreadCrumbsAriaCurrent`), the Responsive page rewritten around claims and `SvLayerAllocation`, and the stale class name replaced.

- **The breadcrumb bar's `aria-current`.** `SvBreadCrumbsTile` set `aria-current="location"` on the last crumb; `SvBreadCrumbsView`, which replaced it on 2026-06-12, does not. Put it back, with a headless check.
- **Docs that describe code that is gone.** [Responsive](../../Views/Responsive/) explains compaction with `compactNavAsNeeded` and `updateWidthForWindow`, both removed by the compaction coordinator; rewrite it around claims and `SvLayerAllocation`. [Accessibility](../../Accessibility/), [Internationalization](../../Internationalization/) and [Auto-Generated Views](../../Views/Auto-Generated%20Views/) still name `SvBreadCrumbsTile`.

### 2. Keep the framework free of app names (was B) — done (2026-11-23)

**Built:** `TestUndefinedClassNames` fails when framework code uses a name as a class (`extends`, `new`, `instanceof`, `.clone()`, `.shared()`, a slot type, `SvGlobals.get`) that no framework file defines, that is not a platform API, and that is not listed with its reason. It found no app names, and two real faults, both fixed: an audio file read through `SvResourceFile` made an `SvSoundResource`, a class that never existed (seen decoding to an `SvWaSound` in a browser after the fix), and a slot type spelled `"NumbeStringr"`. It does not read prose in strings, so it could not see the prompt example below. **The prompt example** (Steve chose a neutral one, 2026-11-23): `SvToolDefinitions` now shows a made-up `addNote` tool, marked as not in the model's list; the game's own `rollRequest` examples stay in its prompt files (`DiceRollToolPrompt.txt`), and an assertion that the framework's prompt mentioned `rollRequest` is gone. Three comments still name `rollRequest` as an example of a tool that waits for the user.

What was planned: the ratchet test, like `TestPlatformGlobalsInModels`: fail when framework code references a class that no framework file defines. It needs no app prefix, so it stays general, and it stops the drift the 2026-11-18 cleanup undid. One known use stays until Steve chooses: the tool instructions every AI conversation receives (`SvToolDefinitions`) use the app's `rollRequest` and `UoRollRequestMessage` as their worked example. The recommendation is a neutral example made up for the framework, with the game keeping its own in its prompt files; it changes the game's prompt, so it waits on that choice. Details in [Naked Objects Issues](../Naked%20Objects%20Issues/#app-names-in-framework-code).

### 3. Navigation announcements, with the entry point's second pass — built (2026-11-23), not yet heard with VoiceOver

**Built:** a model's focus notes are selected on behalf of a `"program"` request, and a browser says the title of a place code moved the user to, through one polite live region (`SvLiveAnnouncer`). Checked headless (`TestNavigationEntryPoint`) and in Chromium against `just launch` (`tests/e2e/navigation-announcements.spec.js`, new; `navigation-entry-point` and `meta-plan-step-a` still pass). Still to do: listen with VoiceOver. See [Accessibility Testing & Tuning](../Accessibility%20Testing%20%26%20Tuning/#navigation-announcement-mechanism).

What was planned:

The first feature in [Accessibility Testing & Tuning](../Accessibility%20Testing%20%26%20Tuning/#navigation-announcement-mechanism), and the last open part of Browser Cleanup. A path change now says who caused it, so announcing a `"program"` navigation is a listener and a live region. It is right only once the focus-and-expand notes and the other unrequested path changes go through `navigate()` ([second pass](../Browser%20Cleanup/#second-pass-open)); today they are recorded as the user's and would go unannounced. Checked in a browser with VoiceOver, not only headless.

### 4. Tile Container Views: the wrapping grid — built (2026-11-23)

**Built** as recommended and agreed (2026-11-23): a node answers `nodeChildrenLayout()` `"grid"`; `SvTilesView_grid` lays its tiles out as cells that wrap, fills whenever shown, moves by arrow keys in two dimensions, and reorders by drag with the cells kept in the grid. A character's (and a location's, and a trap's) artwork is the first user. Checked headless (`TestTilesViewGrid`) and in Chromium (`tests/e2e/artwork-grid.spec.js`). The grid's drag found that **reordering any list by drag had been broken**: the placeholder's slot type refused the placeholder, and the drop handed `setSubnodes()` a plain Array, which a subclass's slot refused after the moved node had been removed, so the node was lost. Both fixed, with a list check in the same spec. See [Tile Container Views](../Tile%20Container%20Views/#the-first-grid-built-2026-11-23).

What was planned: `setNodeTilesViewClass()` and the first grid. It waits on nothing (decided 2026-11-20), and the manual accessibility passes and the Photo Gallery case study wait on it. Its ARIA roles come with it.

### What was "not next" then

More slot constraints are declared where a wrong value is seen, not as a project (each is a decision about stored data). The two hand-kept promises in [Cleanup Notes](../Cleanup%20Notes/#hand-kept-promises) waited until their files were changed (converted 2026-12-13). Promise-wrapped slots wait for a first user. The rest of the compaction coordinator's part D, and the companion's missing hints, wait for a case that needs them. A review of compaction parts C and D, which shipped without one, is welcome whenever a reviewer is free; its questions are in [For the next pass](../Compaction%20Coordinator/#for-the-next-pass).

## Done: the 2026-11-18 steps

- **A. A browser pass over steps 2 to 5** (2026-11-19). Run against `just launch` and the deployed dev project, in Playwright specs that cost nothing to rerun: `hosted-table-invite-signup`, `meta-plan-step-a`, `editability-browser-pass` and `editability-views-browser-pass`. It found and fixed an empty catalog under `just launch` (since 2026-11-13) and Cmd+D duplicating into a read-only list; `TestEditabilityInViews` now also fails on a view method that changes a node's list without asking. It showed that a player cannot reach the catalog's nodes or a character's raw number fields by hand, so for players the view refusals and a field's error sentence are a second line behind the server's refusal and the patch preflight. **Still unseen:** a failed fetch from Cloud Storage rather than the local pool (needs a deployed project), and the narrated-sentence highlight during real narration.
- **B. App names.** Carried forward as step 2 above.
- **C. One navigation entry point** (2026-11-19). `SvBrowserView.navigate(aRequest)`; see [Browser Cleanup](../Browser%20Cleanup/#one-navigation-entry-point). The compaction coordinator followed it and was released 2026-11-22.

## Where Things Stand

| Plan | State | Note |
| --- | --- | --- |
| [Complete Protocols](../Complete%20Protocols/) | Done | Defaults on base classes, `SvJsonSerializableProtocol`, and a ratchet test. |
| [Lazy Slots](../Lazy%20Slots/) | Shipped | Rewritten to describe what shipped; a few items remain. |
| [Async Final Initialization](../Async%20Final%20Initialization/) | Closed | Its main case was solved by manifests and then lazy loading. |
| [Naked Objects Issues](../Naked%20Objects%20Issues/) | Done | Every listed class moved; seen in a browser 2026-11-19. App class names were taken out of framework code (2026-11-18), and `TestUndefinedClassNames` keeps them out (2026-11-23). The prompt example is now neutral (2026-11-23). |
| [Cleanup Notes](../Cleanup%20Notes/) | Opportunistic | The runtime-risk items are fixed, and the hand-kept promises converted (2026-12-13); the rest are for when a file is being changed anyway. |
| [Promise-Wrapped Slots](../Promise-Wrapped%20Slots/) | Core done, unused | One shared promise per value, retry after failure, recompute on a dependency change; no slot uses it yet. |
| [Capabilities & Permissions](../Capabilities%20%26%20Permissions/) | Built, seen in a browser | Every view edit path asks the editability cascade; the server says who may write; a refused commit reloads and says so. Read, share and create hooks wait for a need. Not yet run on the Spanner backing. |
| [JSON Schema](../JSON%20Schema/) | Slot constraints built | A slot's `minimum`, `maxLength`, `pattern` and the rest reach the schema, the field's error text, ARIA and a refused AI patch. The app declares its first few. Class-level keywords and type unions are left. |
| [Browser Cleanup](../Browser%20Cleanup/) | Built | All four parts: the entry point (2026-11-19, second pass 2026-11-23), the compaction coordinator (released 2026-11-22), composable breadcrumbs and the companion (2026-06-12). The companion's missing hints wait for a node that uses one. |
| [Compaction Coordinator](../Compaction%20Coordinator/) | Released | Parts A to D in production 2026-11-22; C and D had no outside review. The rest of part D waits for cases. |
| [Accessibility Testing & Tuning](../Accessibility%20Testing%20%26%20Tuning/) | Started | Navigation announcements and the breadcrumbs' `aria-current` built 2026-11-23, checked in Chromium; a VoiceOver check is next. Automated checks built 2026-12-23 (`npm run test:accessibility`), with a list of known issues to work through. |
| [Tile Container Views](../Tile%20Container%20Views/), [Tile Views](../Tile%20Views/) | Grid built | The wrapping grid is built (2026-11-23), first used by artwork; the table and scrolling follow. Large collections rewritten around windowed collections. |
| [Calendar Views](../Calendar%20Views/) | Done | All six steps built 2026-12-10 to 12-12: grids of options, the day and weekday of the month, a full date, and the calendar protocol. The app's scheduler (Dean) is the first user. |
| [Records Server](../Records%20Server/) | Steps 1 to 6 built 2026-12-13 | In undreamedof.ai's production by 2026-12-15: its records go through the shared core. Next: a Spanner notifier, if several servers need watch. |
| [AI Services](../../Services/AI%20Services/) (tools and object messages) | Built 2026-12-14 to 12-15 | No plan page; see [above](#ai-tools-and-object-messages-done-2026-12-15). Ordinary tools got required parameters on 12-15. |
| [Navigation Feedback](../Navigation%20Feedback/) | Measuring tool built | Next step 2 above: measure the app with `?navtiming=1`, then choose the fix. |
| [Table Arrangement](../Table%20Arrangement/) | Design proposed | Open questions; first use is the app's inventory. |
| [Undo & Redo](../Undo%20%26%20Redo/) | On hold | 2026-12-24: worth having in general form, but not yet. The plan records the design, what the discussion changed, and what would bring it back. |
| [Sv Companion View](../Sv%20Companion%20View/) | Shipped | In production since 2026-07-07; small leaf behaviors remain. |
| [Boot Loading View](../Boot%20Loading%20View/) | Shipped | In production; its deferred items stay deferred. |
| [Summary Format](../Summary%20Format/) | Phase 1 shipped | Template rendering (2026-08-06); the structured editor is not started. |
| [Case Studies](../Case%20Studies/) | Later | Contacts can run early. |
| [Emergent Capabilities](../Emergent%20Capabilities/) | Ideas | Each candidate now points to the plan that takes it. |
| [Async Navigation](../Async%20Navigation/), [Graph Database](../Graph%20Database/) | Directions | No work planned. |

## Recommended Order

### 1. A test runner — done (2026-11-15)

`npm test` (or `just test`) rebuilds `build/_index.json`, then runs every `tests/headless/Test*.js` in its own process, one at a time, with a timeout each; arguments filter by file name (`npm test -- Record`). The tests share LevelDB databases under `data/leveldb/`, so they can't run in parallel. The first full run found one flaky test, `TestWindowedCollections`: classic-level's `close()` resolves before LevelDB lets go of its files, so a quick reopen sometimes failed. `SvIndexedDbFolder` now retries such an open briefly, and the test's sleeps are gone. All tests pass (73 then; 80 after steps 2 and 3), in under a minute.

### 2. The model/view boundary — done (2026-11-15)

[Naked Objects Issues](../Naked%20Objects%20Issues/): add the environment accessors and view actions, move the nine classes onto them, then add the ratchet test. The list is short, and the headless and swappable-UI claims depend on it.

**App names (2026-11-18), the boundary's other side.** The framework must not know the app, and an audit found it did in a few places: a dead `session()` that looked up `UoSession`, a default tile named `UoChatInputTile`, an error message naming `UoBuildEnv`, and app classes used as examples in comments and a test fixture. All gone (strvct `9bf3aadd`), except the prompt example in next step B.

### 3. Runtime-risk fixes — done (2026-11-15)

- `markPid()` is iterative ([Cleanup Notes](../Cleanup%20Notes/#can-fail-at-runtime)).
- A promise-wrapped slot's cached promise is cleared when it fails ([Promise-Wrapped Slots](../Promise-Wrapped%20Slots/#error-recovery)). Its getter had never worked; the feature was then finished properly (one promise every caller shares), though nothing uses it yet.

The rest of Cleanup Notes is for when a file is being changed anyway.

**Shared promises (2026-11-15), which came out of this step.** Finishing the slot feature raised the question of the code that hand-kept a `fooPromise` for work several callers ask for at once. An audit of those copies found each had something wrong (a failure cached forever, a retry that never ran, a finished run clearing a newer one, an unhandled second rejection, work that carried on after being abandoned). `Object_sharedPromises.js` now gives every object three helpers (once, one at a time, fresh), and 23 hand-written copies in the framework and the app moved onto them. See [Async Patterns](../../Programming%20Idioms/Async%20Patterns/index.html). The last two framework copies were converted on 2026-12-13 (`SvBlobPool`; `SvSyncableJsonGroup`, whose stored "fetching" state left a node saved mid-fetch never fetching); see [Cleanup Notes](../Cleanup%20Notes/#hand-kept-promises).

### 4. Capabilities & Permissions — built (2026-11-17), seen in a browser (2026-11-19)

The most user-facing value: the failure it describes is silent data loss. **Its first step is done (2026-11-16):** titles, drags in and out, reordering, desktop drops and three field paths now ask the cascade, a refused drop says so, and `TestEditabilityInViews` fails on a view that reads a raw capability.

**The rest followed (2026-11-17).** The server now tells the client, with every read, whether the caller may write; the cloud store remembers it and a document's pool carries it into the cascade, so the views and the commit cannot disagree. A commit refused for permission reloads the cloud's copy and tells the user. The work found that the client had been discarding the server's error codes, so no refusal was ever recognized as one. Not done, by decision: separate read, delete, share and create hooks, and a live push of role changes.

### 5. JSON Schema and validation

Additive, and tighter schemas improve AI tool calls at once. Start by emitting the `minimum` / `maximum` annotations that the ARIA code already reads.

**Slot constraints — done (2026-11-17).** Ten setters on `Slot`, named after their JSON Schema keywords, with four readers: the schema, the error sentence a field shows, ARIA, and the setter's warning. An AI patch that breaks one is refused before anything is applied. See [JSON Schema](../JSON%20Schema/#what-was-built). `pattern` joined them on 2026-11-18 (`setPattern`, replacing the schema-only `setJsonSchemaPattern`). The app declared its first bounds the same day, after scanning its stored data for values outside them. What remains is declaring more where a wrong value is seen (each is a decision about stored data), and the class-level keywords and type unions when a case needs them.

### 6. Browser Cleanup — built

One navigation entry point (2026-11-19); the compaction coordinator (released 2026-11-22); composable breadcrumbs and the auxiliary view, which turned out to have been built on 2026-06-12 as `SvBreadCrumbsView` and the companion. The entry point's second pass is left, and goes with the navigation announcements (next step 3).

### 7. Tile Container Views and Tile Views

The wrapping grid is built (step 4 above). The table, scrolling over windowed collections, and the list/grid switcher are next when a case needs them. Meter and badge tiles can be done at any point.

### 8. Accessibility

The navigation announcements are built (step 3), not yet heard with VoiceOver. The manual passes can start: the first grid is built (step 7).

### 9. Case Studies

Contacts can run as early as step 2, as a gap-finder; what it finds comes back to this page. The rest once their features exist.

## Not Yet Plans

- **The [First Principles](../../First%20Principles/) essay** is on hold (2026-11-23) until after the Thanksgiving break, or when Steve has time. He edits it by hand first, then asks for help.

- **Schema migration.** Class renames are handled (`classNameConversionMap()`); slot type changes and custom migrations aren't. Write a plan when a real type change needs it, taking in the migration item from Emergent Capabilities.
- **Choosing lazy slots by default** (from [Lazy Slots](../Lazy%20Slots/#what-remains)): whether windowed or pool-backed collections should be lazy without being asked.
