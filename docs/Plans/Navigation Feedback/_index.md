---
subtitle: Show the selection immediately, then the loading state, then the content — a tap currently paints nothing until the next column has fully materialized
completion: 10
---
# Navigation Feedback

> Status (2026-12-23): **the measuring tool is built ([below](#measuring-it)); the app has not been measured, and no fix is built.** The mechanism is confirmed in code; the *cause of the latency* is not yet measured, and one constraint (deep navigation is a synchronous recursive walk) rules out the simplest version of the fix.

Tapping a tile produces no visible response until the next column is fully built. If that takes a moment, the app looks frozen and the tap looks dropped, so the natural reaction is to tap again. Some delay is unavoidable when the next node genuinely has to load — the defect is the *absence of acknowledgement*, not the wait.

Wanted, in order: the tile looks selected **immediately**, the next column shows it is working, and the content fills in when ready.

## Why nothing paints today

A tap runs start to finish inside one synchronous event turn:

1. `SvTile_gestures.justTap()` → `column().didTapItem(this)`
2. `SvTilesView_selection.js:73` — `anItem.activate()` sets `isSelected`. Because that slot is `syncsToView`, this only **schedules** a view sync; it writes nothing.
3. Same turn — `didChangeNavSelection()` → `SvStackView.js:554` → `syncFromNavSelection()` builds the next column and materializes its node.
4. The turn unwinds, and only now does `SvEventManager.syncIfAppropriate()` run. It gates on `eventLevelCount() === 0`, so `SvSyncScheduler.fullSyncNow()` fires **after** step 3.

So the selection style and the new column are flushed in the same pass and the browser gets **one** paint, after the load. There is no frame in which the tile looks selected and the next column is still empty. This is a structural consequence of end-of-turn syncing, not a missing style rule.

Corroborating measurement already in hand, from a prod Safari log:

```
REPORT [long-event] {"durationMs":1429, "event":"MouseEvent",
                     "handler":"SvTitledTile_… ->SvTapGestureRecognizer.onMouseUp"}
```

## The trap in the obvious fix

The tempting one-liner is to defer step 3 — `scheduleMethod("didChangeNavSelection")` instead of calling it inline. **That does not work, and it is worth writing down so nobody spends an afternoon on it.**

`SvSyncScheduler.fullSyncNow()` loops `while (this.actionCount())`, so an action scheduled *during* a flush is processed in that same flush. Deferring through the framework's own scheduler keeps everything inside one JS turn, and the browser still never paints. (This is also why a boot can legitimately show seven `processSets` passes.)

Getting a paint requires yielding to the event loop for real — a macrotask. And per the [rAF hazard](../../../CLAUDE.md), it must **not** be a bare `requestAnimationFrame` await: rAF never fires in a background tab or the playtest container, so unraced it would hang navigation completely in exactly the environment used for automated playtests. A `setTimeout(…, 0)`, or a timeout-raced rAF.

## The constraint that shapes everything

**Deep navigation is a synchronous recursive walk and must stay one.** `SvStackView.selectNodePathArray()` selects a tile, then immediately does `const childStack = this.nextStackView()` and recurses into it. It depends on the next column existing *synchronously* after selection.

Its callers are the paths that would break:

- `SvBrowserView.selectNodePathString()` / `selectNodePathArray()`
- the `onRequestNavigateToNode` observation
- `UoUserInterface.js:399,409`
- the breadcrumb navigation, and the `createNewCharacter` → Character Assistant handoff (which already needed a deep-nav retry fix once)

So the yield **cannot** live in `didTapItem` or `didChangeNavSelection`, both of which are shared with programmatic navigation. It has to be scoped to the interactive tap entry point only, leaving the programmatic path exactly as it is. Two entry points, two behaviors, one shared implementation underneath.

This is the finding that makes this a plan rather than a patch.

## What is actually slow — unmeasured

Not yet known, and the plan should not pretend otherwise. Candidates:

- **Synchronous local materialization.** `SvStoreRef.unref()` is `this.store().objectForPid(this.pid())` — synchronous. A large subtree resolves as straight-line main-thread work.
- **View construction** for a column with many tiles.
- **An async cloud read.** The same log shows `4322ms` on `/api/nodes/read-node`, so this is real for cloud-backed nodes.

The difference matters, because **for synchronous work no spinner can animate** — the main thread is blocked. A static skeleton that painted *before* the block is honest; an animated spinner is not. And the mix determines whether stage 3 below is "wait for a callback" or "make this load actually async", which is a much larger change.

Caveat on the numbers: several long-event durations in that session (14.9s, 8.8s on a *mouse move*) are almost certainly inflated by a paused Safari Web Inspector — `recordCompletedEvent` measures raw `performance.now()` wall-clock and nothing subtracts paused time. **The 1429ms tap should be re-measured with no inspector attached before it is treated as the real cost.**

## Design

Three stages, each independently useful, in the order they pay off.

### Stage 1 — acknowledge the tap

Commit the selection, yield one macrotask, then run the navigation. Fixes "did my click register?" regardless of what the latency turns out to be, and is the whole of the user-visible win if loads are mostly fast.

- Scoped to the tap path only (see the constraint above).
- Needs re-entrancy handling: if a second tap arrives during the yield, the later selection must win and the stale pending navigation must be dropped, not run. Otherwise two column builds race.
- `syncFromNodeNow()` (`SvNodeView.js:449`) already exists if a targeted flush is preferable to waiting for the end-of-turn pass.

### Stage 2 — a loading state on the next column

The column exists as soon as selection changes; when its node is not materialized it should render a skeleton rather than blank. Blank reads as "empty", which is the other half of the complaint.

**There is no spinner or skeleton view in the framework today** — `SvBootLoadingView` is boot-only. This is net-new view code, not wiring.

Two sub-decisions:

- **Delay before showing it.** Showing a skeleton for one frame on a fast navigation is worse than the pause it replaces — it flickers. Wanted: only appear if the load exceeds roughly 150 ms, which means a timer that is usually cancelled.
- **Stale content or empty?** `didTapItem` already calls `unselectTilesInNextColumn()`. Keeping the previous column's content visible-but-dimmed until the new content arrives is calmer than clearing to a skeleton, but risks the user reading stale content as current. Leaning dimmed-stale for a same-shape navigation and skeleton for a cold one, but this is a judgement call to settle before building.

### Stage 3 — fill in on arrival

Largely how the view layer already behaves, **provided** the placeholder is a real view state that a later notification replaces, rather than an empty column nothing re-syncs. For the async cloud path this needs a completion signal; for the synchronous path the content is simply there in the next turn.

## Issues to settle before building

1. **Programmatic navigation must not change.** Non-negotiable, per the constraint above. A test should pin it: a deep `selectNodePathString` still resolves within one turn.
2. **Re-entrancy.** Rapid taps, and arrow-key navigation where a held key generates many events. Coalesce to the latest selection.
3. **Focus ordering.** `didTapItem` calls `anItem.focus()`. If navigation is deferred, focus moves before the target content exists — keystrokes in that window need a defined destination.
4. **Existing e2e specs.** Any spec that clicks a tile and immediately asserts on the next column will need to await it. The blast radius should be measured before the change lands, not discovered in CI.
5. **Boot-time path restoration.** Restoring the last nav path walks the tree with the same machinery. It must keep using the synchronous path — if it were deferred, each step would become an async hop and the retry logic that already exists there would get harder.
6. **No new forced layout.** Skeleton insertion and removal must follow the [DOM read/write rule](../../../CLAUDE.md) — no measuring after writing — and be checked with `?thrash=1`. A navigation-time reflow would trade one stall for another.
7. **One extra frame on every navigation.** The yield costs ~16 ms even when the load is instant. Acceptable for acknowledgement, but it means fast navigation gets very slightly slower in exchange for always feeling responsive.
8. **Model/view separation.** "Is this column still loading" is view state and must not become an `isLoading` slot on a model node. The legitimate model-side question is whether a slot's value is still an unresolved `SvStoreRef`, which is a store query. Worth being deliberate here — this is exactly the boundary that gets crossed by accident.

## Measure first

Before any of it: instrument navigation latency and re-measure with no inspector attached. Wanted per navigation — time to selection paint, time to content paint, and whether the materialization was local or a cloud read. That says whether stage 1 alone is sufficient, whether the 150 ms skeleton threshold is ever reached, and gives a before/after number rather than an impression.

## Measuring it

Built 2026-12-23: `SvNavigationTimer`. Load the app with `?navtiming=1` anywhere in the url (after the hash is fine) and tap around. Each tap on a tile logs one line. Then, in the console:

```javascript
copy(SvNavigationTimer.shared().report())   // a table in the console; tab-separated text on the clipboard
SvNavigationTimer.shared().reset()          // forget what was measured
```

`tapToPaint` is what the user waits with nothing on screen. Four parts add up to it:

| Column | From → to | A large number means |
| --- | --- | --- |
| `busy` | the browser got the event → our handler began | the page was already doing something else |
| `handler` | → the tap handler returned | slow work in the tap itself: building the next column, `onTapOfNode()` |
| `sync` | → the end-of-event sync finished | making and filling views, usually a column with many tiles |
| `draw` | → the frame was drawn | the browser's own style, layout and paint on the main thread |

`loading` (with `loads`) is the time spent materializing stored objects. It is part of `handler` and `sync`, not beside them. `tapToSettled` is when the columns last changed after the paint, so it shows content that came late, from the cloud for instance; `requests` counts every request the page began meanwhile, whoever made it. `first` is the first tap on that node since the page loaded.

What it does not do: time arrow keys or navigation from code, or subtract time spent paused in a debugger. Measure without breakpoints.

**Tried on a small test app** (2026-12-23, headless Chromium on a Mac, so the proportions matter and not the numbers): a column of 5 tiles painted about 27 ms after the tap. A column of 300 took about 250 ms, nearly all of it in `sync` and about the same on a second visit. So the views of a long column are a real cost with no loading at all, and they are made in the end-of-event sync, not inline in the handler as the walk-through above suggests. This does not change the trap or the constraint, and stage 1's yield would still come before both.

**What to collect in the app:** with a real account, two taps each on the account, a character, a long section of a character, a campaign, a location, and a session with a long chat; once on a desktop and once on a phone. Save the text from `report()` for each.

## Long columns

**Profiled 2026-12-23** in a small test app, headless Chromium on a Mac: a column of 300 plain tiles, nothing to load. This is not the app, and a phone will be slower. Times are from the tap to the end of its turn, the median of 12 visits, with old and new code alternated twice; the rounds agreed within 4 ms.

| | Time |
| --- | --- |
| As it was | 230 ms |
| Listeners copy their settings once, when they start (built) | 185 ms |
| And each class remembers which slots need setting up (built) | 140 ms |

**The time is spent creating tiles, not laying them out.** Style and layout together were about 3 ms a visit. Creating a tile costs about three quarters of a millisecond, and all of a column's tiles are created before the first paint, on every visit: leaving a column discards its views.

Within a tile, the large parts are its event listeners (about 27 active ones each), its three text views, and going through every declared slot of every object to find the few that need work.

**Memory is not a problem.** After 20 visits the heap had grown by under 2 MB and the browser's listener count had not changed, so discarded tiles are freed. `SvEventListener.listenCount` keeps rising only because discarded listeners are never stopped.

### Choices

1. **Listeners copy once.** `SvEventSetListener` handed its target, delegate and capture setting to each of its listeners on every change, then again on starting. Now only on starting. Small and safe.
2. **Remember which slots need setting up**, per class, in `ProtoClass.initializeSlots()` and `finalInitSlots()`. This speeds up creating *every* object, not only tiles: across the framework's classes, 96% of slots need nothing. A slot's settings can change after its class is defined (a category adds a slot, an override changes one), so `Slot.noteSetupChanged()` makes every class work its list out again. Built 2026-12-24 (`ProtoClass.slotsNeedingSetup()`, `TestSlotsNeedingSetup`).
3. **Create the visible tiles first**, and the rest over the next frames. The only choice whose first paint does not grow with the column. It is also the largest: scrolling to a tile, selecting it and the keyboard all assume every tile exists.
4. **Keep a column's views when leaving it.** Helps revisits only, and costs memory.

**Recommendation:** 1 and 2 are built. Do 3 only if measurements in the app show long columns are what people wait for.

## Picking this up cold

Notes for a session that starts here with no memory of the discussion.

**Only the measuring tool has been built** (`SvNavigationTimer`, `SvTapTiming`, and the pools' load meter). Nothing about navigation itself has changed.

**Read these three places first, in this order** — they are the whole mechanism and it is not obvious from either end:

1. `SvTilesView_selection.js` `didTapItem()` — `activate()` only *schedules* a sync
2. `SvStackView.js:554` `didChangeNavSelection()` → `syncFromNavSelection()` — the inline column build
3. `SvEventManager.syncIfAppropriate()` — gates on `eventLevelCount() === 0`, so the flush is strictly after (2)

**Do not re-derive these two conclusions; both cost real time to establish:**

- `scheduleMethod`/scheduler deferral does **not** produce a paint. `fullSyncNow()` loops `while (actionCount())`, so work scheduled during a flush joins that flush. Only a macrotask yield works, and not a bare rAF (playtest container).
- `selectNodePathArray()` recurses into `nextStackView()` synchronously. Programmatic navigation therefore **cannot** be deferred, so the yield belongs at the tap entry point only, not in `didTapItem`/`didChangeNavSelection` which both paths share.

**Do not trust the latency numbers in the prod log that prompted this** (1429ms tap, and especially 14.9s / 8.8s elsewhere). `SvEventManager.recordCompletedEvent()` measures raw `performance.now()` wall-clock and nothing subtracts debugger pause time, and that session had a Safari Web Inspector attached. Re-measure with no inspector before sizing anything. Separately: a probe that reports debugger pauses as application slowness is its own defect worth fixing, since it teaches you to discount the reports that matter.

**Start with the measurement step**, not stage 1. It decides whether stage 1 alone is the entire user-visible win, and whether the 150 ms skeleton threshold is ever crossed. Building stage 2 first risks writing skeleton views for a delay that turns out to be 40 ms.

**Related work in flight:** the Uo Theme plan touches tile and column CSS. A skeleton/loading state needs theme tokens rather than hardcoded colors — check that plan's token set before inventing any.

## Tests

- Deep `selectNodePathString` still resolves synchronously (pins issue 1).
- Two taps in quick succession end with the second tile selected and one column build, not two.
- A tap on a slow node paints selection before content — assert ordering, not wall-clock.
- `?thrash=1` clean across a navigation.
