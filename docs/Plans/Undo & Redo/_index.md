---
title: Undo & Redo
subtitle: One undo stack per document, where a step is everything one user action changed. Transactions already record what a step needs; undoing makes a new edit rather than rewinding history.
completion: 0
---
# Undo & Redo

**Status (2026-12-23): design proposed, nothing built.** Everything here is open for discussion; the [open questions](#open-questions) come with recommendations. Claims about existing code were read in the source, not tested.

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
