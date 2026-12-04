---
title: Table Arrangement
completion: 0
subtitle: Show a collection as a table — one row per subnode, one column per chosen field — by aligning the tiles the framework already draws. A hint names the role; the cells stay field tiles, so editing, theme and accessibility carry over. First use is a character's inventory.
---
# Table Arrangement

**Status (2026-11-09): DESIGN PROPOSED, nothing built.** The scope and the overall shape were agreed in discussion (below, *Decided*). The mechanics are a proposal for review, and the open questions are open.

## The idea

A list of items that share a class (inventory, a party roster, a spell list) is often read as a table: one row per item, its short fields lined up in columns so they can be compared at a glance. Today the framework can show such a collection only as a column of summary tiles, where each item's fields are one navigation step away.

A table is not a new kind of view. In the terms of the [Naked Objects paper](../../Naked%20Objects/index.html) it is an **arrangement**: the same subnodes in the same column, with their fields **aligned across siblings**. So this plan does not draw a table; it aligns the tiles the framework already draws.

## Decided

- **One hint names the role.** A node asks for its subnodes to be arranged as a table. It does not choose a view class.
- **The framework picks the implementation from the kind of collection.** Three are foreseen:

  | Collection | Implementation | Plan |
  |---|---|---|
  | Ordinary in-memory subnodes | **Aligned tiles**: every cell is a field tile | **This plan** |
  | Large or windowed subnodes | A dense table renderer | Only if the aligned tiles prove too heavy; not planned |
  | Query-backed pools (IndexedDB indexes, cloud SQL) | A query grid: rows are query results, sort and filter push down to the query | Last; its decisions (is it a kind of pool, access rules) wait until we focus on it |

- **This plan covers the first only.**

## Rules (proposed)

### The hint

Placement and arrangement are separate decisions (paper §3), so arrangement gets its own hint rather than a fourth value of `nodeChildrenLayout`:

```javascript
nodeChildrenArrangement () {
    return "table"; // "list" (default) | "table"
}
```

Kept separate, the two compose: a table can be a column's contents, or a section of an inline document (an inventory section in a character sheet).

### Which fields are columns

- **The row's class chooses them**, in order: `nodeTableColumnSlotNames()` on the row node, e.g. `["name", "count", "itemType", "rarity", "weight", "value"]`.
- **Default** (no override): the row's visible subnode-field slots that hold a primitive value (string, number, boolean, option), in declaration order. Long text such as `description` belongs in the row's detail, so a class with long fields should name its columns.
- **Headers** are the slots' labels, translated at the model→view boundary like any label.
- **Mixed row classes**: columns come from the first row's class (open question 2).

### Rows and cells

- **A row is a tile** (`SvTableRowTile`, a sibling of `SvInlineSectionTile`): it holds a field tile for each column slot of its node, laid out horizontally.
- **A cell is the ordinary field tile in a compact presentation**: the key is hidden (the header carries it), the value is shown, and padding and type come from theme tokens (`--sv-table-cell-*`). So editing (double tap, as in a column), validation, sync per node and theming are the field tile's, unchanged.
- **A node-valued cell** (a reference or a child object) shows its title. Tapping it opens it in the next column, as any non-inlined tile does.
- **A row is selectable as a list tile is**: tapping a row (not an editable value) selects it and opens its node in the next column. A table therefore composes with master-detail, and a row's full detail, including fields that are not columns, is one step away.
- **Row actions** (delete, reorder by drag) are the tiles view's, as in a list.

### Layout

- The tiles view, in a new category `SvTilesView_table` (as `SvTilesView_inline`), becomes a CSS grid whose `grid-template-columns` comes from the column list. Each row tile spans every column and lays out its cells with `grid-template-columns: subgrid`, so cells align across rows **without any measuring**.
- A header row is the first grid row, drawn by the tiles view from the column labels.
- Column widths: `minmax(<min>, auto)`, with an optional per-column hint later. The CSS does the sizing, not code.
- **Narrow widths**: the grid scrolls horizontally, with the first column pinned (`position: sticky`). Falling back to the list when the columns don't fit would need the container's width, which must not be measured per sync. If we want it, it reads a cached width (as `SvStackView.cachedRootWidth`) and is a later step.
- DOM rules apply (strvct `CLAUDE.md` § *DOM Reads and Writes*): no geometry is read on sync, and `?thrash=1` stays clean with the table open and a field being edited.

### Accessibility

`role="table"`, `row`, `columnheader`, `cell`, through the `SvNodeView_accessibility` pattern. Arrow-key navigation between cells (`role="grid"`) is a later step; for now a row is one stop in the tile order, as in a list.

## Milestones

1. **Aligned rows, read and edit.** The hint, the column choice, `SvTableRowTile`, compact cells, the header, horizontal scroll with a pinned first column, row selection opening the next column. Verified in a developer-mode **Table Lab** (as the Inline Lab): columns aligned at 1600px and at 420px, an edit in place, a row opening its detail, `?thrash=1` clean. Plus an e2e spec.
2. **Pilot: a character's inventory.** `UoItems` answers `"table"`; `UoItem` names its columns (name, count, type, rarity, weight, value). Check that the density is right and that a long inventory scrolls smoothly. **If the cells cannot be made compact or fast enough, record why here**: that is the evidence for the dense renderer.
3. **Sorting.** Tapping a header sorts the rows as **view state**: it does not reorder the subnodes. Whether the choice is remembered (per node, per player) is open question 4.
4. **Inside an inline document.** A table as a section of a character sheet. This depends on the sheet showing the character's own nodes rather than derived lines (see Inline Navigation, *Version 1 departs from the design*).

## Open questions

1. **The hint's name and values.** `nodeChildrenArrangement` with `"list"` / `"table"`, or another name? Does the wrapping grid in *Future Work › Tile Container Views* become a third value later?
2. **Mixed row classes.** Use the first row's columns, the columns of the rows' nearest common class, or the union with empty cells?
3. **Choosing columns.** A method on the row class (`nodeTableColumnSlotNames`), or a slot annotation (`setIsTableColumn(true)`)? The method keeps the order in one place, while the annotation sits beside each slot's other flags.
4. **Remembering sort and column choices.** Not at all, per node, or per player? This is the paper's "user-chosen lenses" question applied to tables.
5. **Narrow fallback.** Is horizontal scroll enough, or should a table become a list on a phone (needing the cached width above)?
