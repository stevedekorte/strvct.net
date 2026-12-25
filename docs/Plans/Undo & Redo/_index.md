---
title: Undo & Redo
subtitle: One undo stack per document, where a step is everything one user action changed. Transactions already record what a step needs; undoing makes a new edit rather than rewinding history.
completion: 0
---
# Undo & Redo

**Status (2026-12-24): on hold, nothing built.** Steve's call: worth having in strvct in a general form, but hard to get right, and not worth enough to the game's players now. The design below was written 2026-12-23. A discussion the next day changed parts of it; [read that first](#what-the-discussion-changed). Claims about existing code were read in the source, not tested.

## What the discussion changed

Directions, not decisions. Where they differ from the sections below, these are the later thinking.

**Containers are marked in the tree.** A node has one of three undo states, resolved like the editability cascade (`subtreeIsUserEditable`), where the nearest opinion wins:

| State | Meaning |
| --- | --- |
| No opinion (default) | Changes pass up to the parent |
| Container | Changes here, and those passed up, are recorded here |
| Off | Changes here are not recorded |

- The root of a document is a container unless it says otherwise. This goes by position, not class: a character is a document in an account, but part of the session's document in a session.
- A change is recorded in one container only. Undo stops at the nearest container even when its history is empty, so it never reaches into something else.
- A move between containers changes two histories, and a transaction covers one pool. Leave such moves out until both sides can be undone together.

**One history per container, and each step names its actor**: a user, another player, an AI. Undo for a person means their own latest step there. Separate histories per actor would lose the order of overlapping changes.

**Undo is selective, not a rewind.** Reversing a change to a character or a location must not touch what happened since, such as new messages. The conversation is "off": it is a record of what was said. Steps from one AI reply share a group, so the reply can be undone whole or in part.

**Record "changed by" as well as "changed to".** Hit points go 20 → 15 by mistake, then 15 → 12 from a real hit. Undoing the mistake should give 17. Restoring the old value gives 20, and "the later change wins" leaves 12. A relative change, such as `adjust` makes, is undone by applying the opposite. Lists work the same way, by element. Text and single choices cannot be combined, so there the later change still wins, and undo says so. A relative change that was cut short by a limit must record what was applied, not what was asked.

**Rights are a separate question.** The tree says where a change is recorded; the [editing check](../Capabilities%20%26%20Permissions/) says who may reverse it. Undo makes a new edit, so it is allowed only if that edit would be.

**An AI gets two operations rather than a key:** look at the history (who, what, before and after, and later steps that touched the same things), and undo a chosen step, with a reply saying what was put back, what was not and why. At first only its own steps. The later steps let it judge what values cannot show: undoing "added a sword" makes no sense once a goblin has stolen it.

**In a shared session** the host would keep the history, and other devices would ask it to undo. Undo restores data, not events: narration heard and dice rolled stay.

**What would bring this back**
- A second kind of app to design against, such as a simple single-user editor. The game is the hard case (several people, an AI, shared documents); a general design should also feel ordinary in the easy one.
- Playtests showing that AI mistakes are hard to correct by asking.

If it resumes, start with the [headless spike](#steps), then compare two first uses: an AI undoing its own steps, which needs no view work, and Cmd-Z in a document only one person edits.

## The idea

A strvct app's state is slots and subnodes, and every change to them passes through a few hooks. So undo can be built once, in the framework, and every app gets it for its fields, lists and actions without writing an inverse for each command.

The [Emergent Capabilities](../Emergent%20Capabilities/) page describes this as a journal of slot changes, one undo step per slot change. That is too fine: deleting a tile changes a parent's subnodes, the child's parent and often a selection or a count, and a user expects one Cmd-Z to put all of it back. **The step has to be the user's action, not the slot.**

## What exists

`pool.transaction(fn)` already does most of the recording. While a transaction is open, the first change to an object or collection captures its state before the change (`SvTransaction.snapshotObject`, `snapshotCollection`), and objects created inside are noted. On commit the captures are thrown away.

An undo step is those captures, kept, plus the state after.

Three properties of transactions shape the design:

- **They are synchronous.** An action that awaits something is not covered past its first `await`.
- **They cover one pool.** Touching an object of another pool throws.
- **Rollback writes raw.** It skips setters, hooks and persistence, because what it reverts never happened as far as anyone else knows.

The last one is why **undo cannot simply be a late rollback**. By the time the user presses Cmd-Z the change has been stored, synced to the cloud, and perhaps seen by another player.

## Design (proposed)

### Undo is a new edit

Undoing a step sets the old values through the ordinary setters and collection methods, in a transaction of its own. Persistence, cloud sync, notifications and views then work as for any edit, and other clients see a normal change. If any part throws, the transaction rolls back and the document is as it was.

The cost is that `didUpdateSlot…` hooks run, and a hook that changes other slots will do so again. Those slots are in the step too, so they are set to their recorded values last. Hooks that start I/O are the risk; `SvTransactionContext.noteEffect` already reports them.

### What a step holds

`SvUndoStep`, made from a committing transaction:

- a **label** ("Delete Two", "Edit age") for the menu and for the screen reader announcement;
- for each object, the **slots that differ**, with the value before and after. Whole-object captures are reduced to differences at commit, so a step stays small and does not overwrite slots it never changed;
- for each collection, its contents before and after;
- strong references to removed nodes, so they can be put back.

Only stored slots count. A slot that is not stored (a view flag, a cached value) is left out, as is one marked `setIsTransactional(false)`.

### Conflicts

Between a step and its undo, something else may have changed the same slot: a cloud update, an AI tool call, another person. Undo compares each slot with the value the step left:

- **Still that value**: put the old value back.
- **Something else**: leave it alone. The later change wins.

If nothing in the step can be put back, the step is dropped and the user is told. For a collection the check is per element (is the removed node still absent, the added one still present), so an unrelated item added since does not block undoing a delete.

### One stack per document

`SvUndoManager` belongs to a pool, and a pool is one document. It holds an undo list and a redo list. A new step clears the redo list. The lists are **in memory only** and capped (100 steps), so they are gone after a reload.

It is a model class: it knows nothing of keys or menus, and runs headless.

### What starts a step

Only user actions, at the few places the framework already funnels them:

| Action | Where | Label |
| --- | --- | --- |
| Edit a field | `SvField.setValueOnTarget()` | "Edit *key*" |
| Add, delete, reorder, drop | the tiles view's calls into its node | "Delete *title*" |
| Run an action | `SvActionField` | the action's title |

Each wraps its change in `undoManager.step(label, fn)`, which opens the transaction. Changes made outside a step (loads, cloud updates, timers) are never recorded, which keeps "undo" meaning "undo what I did".

**Typing.** While a text view has focus, Cmd-Z stays the browser's own text undo. The step is made when the edit is committed. Fields that commit on every keystroke need their steps merged: same slot, same object, within about a second.

### The view

The browser view maps Cmd-Z and Shift-Cmd-Z (Ctrl on Windows) to the manager of the document being shown. After an undo it announces the label through `SvLiveAnnouncer`. Whether to navigate to what changed is question 4.

### What cannot be undone

- **Work outside the model**: a sent message, a purchase, a generated image. An action declares `setIsUndoable(false)` and makes no step. Undoing past it would be misleading, so it also clears the stack.
- **Asynchronous actions**, past the first `await`. They make a step only if they gather their results first and apply them in one synchronous `step(…)`.
- **Deleting a cloud document.** `SvCloudFolder.removeSubnode()` queues a cloud delete and already refuses to run in a transaction. Undoing that needs a trash folder, which is a separate feature.

## Risks to check first

1. **Putting back a removed node.** Its record is deleted only when the pool is next collected, but nothing has tested re-adding a removed subtree and then storing, reloading and syncing it. Blobs it references are collected separately and may be gone.
2. **Memory.** A step keeps removed subtrees alive. The cap counts steps, not size.
3. **Cost.** Each user action would run in a transaction, which snapshots every object it touches. This should be small for an edit and is unmeasured for a large drop.

## Steps

1. **A spike, headless**: delete a subtree, put it back, store, reload, sync. It settles risk 1, and if it fails the design changes.
2. **`SvUndoStep` and `SvUndoManager`**, with field edits only, and tests: undo, redo, a conflict, a merge, a throwing hook, the cap.
3. **Lists**: add, delete, reorder, drop.
4. **Keys and the announcement.**
5. **Actions**, off by default: an action opts in once someone has checked it.

## Open questions

1. **Should AI tool calls be undoable?** They already run in transactions, so recording them is easy. *Recommendation: not at first.* A game master's changes mid-session are not the player's to undo, and mixing them into the user's stack makes Cmd-Z unpredictable. An assistant editing a document at the user's request is a better case, and could be one step per reply later.
2. **Per document, or one stack for the app?** *Recommendation: per document.* It follows pools, and Cmd-Z never changes something that isn't on the screen. The cost is that dragging between documents makes two steps.
3. **Opt in or opt out?** *Recommendation: on for fields and lists, off for actions*, since only the framework's own edits are known to be safe to reverse. A class can turn it off for its own document.
4. **Should undo navigate to the change?** *Recommendation: yes, if it is not visible*, so an undo is never silent. It should wait for [Navigation Feedback](../Navigation%20Feedback/).
5. **Shared documents.** Each person undoes only their own steps, and the conflict rule protects others' later edits. *Recommendation: accept that* and not attempt operational transforms.
