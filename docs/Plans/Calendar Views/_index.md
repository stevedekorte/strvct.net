---
subtitle: Conventional calendar grids for picking a day, laid out by the generic grid from model nodes rather than drawn by a calendar view.
---
# Calendar Views

**Status:** complete. Steps 1 to 4 built 2026-12-10 (the fixed column count, options as a grid, `SvDayOfMonthField`, `SvWeekdayOfMonthField`); steps 5 and 6 (a full date, `SvCalendarDateField`, and the calendar protocol it draws through) built 2026-12-12. A second calendar waits for an app that needs one. Proposed 2026-12-09; its open questions were settled the same day (below). The first use is picking the day of the month on which a monthly event recurs. The weekday form ("the first Saturday") follows it and must be supported.

![A mock-up of the pickers: the day of the month, the weekday of the month, and a full date drawn as a grid on a desktop and as drill-in lists on a watch](mockup.png)

*A hand-made mock-up (2026-12-10), not the framework's rendering: the day-of-month grid with "Last day" filling its row, the weekday-of-month picker, and one date tree drawn two ways.*

## Why

A date can be inspected and picked today, but not in a form anyone recognizes as a calendar. `SvDateField` drills through `SvDateNode` → `SvYearNode` → `SvMonthNode` → `SvDayNode`, so picking a day means choosing from a list of years, then a list of months, then a list of up to 31 days, one per row. That is correct naked objects, but it is slow, and it hides the shape people look for: days in rows of seven.

Calendars are known to be hard. Almost all of that difficulty lies in the events calendar (week and day views, timed and overlapping events, recurrence editing, dragging), and in confusing a date with a moment in time. This plan does neither. It covers picking a day, which mostly needs only a layout.

## First use: the day of the month for a monthly event

An app scheduling something "every month on the 15th" needs one value: a day of the month. That is not a date. It belongs to no particular month, so there are no weekdays to align to and no year. The picker is a block of the numbers 1 to 31, seven to a row, plus a "Last day" cell after the 31st that fills the rest of its row, so it is chosen like any day and reached with the arrow keys:

```
  1   2   3   4   5   6   7
  8   9  10  11  12  13  14
 15  16  17  18  19  20  21
 22  23  24  25  26  27  28
 29  30  31 [  Last day   ]
```

- **The value** is a number: 1 to 31 for that day, and -1 for the last day of the month. This is iCalendar's `BYMONTHDAY` (RFC 5545), so a schedule can be exported to a calendar invite without translating it.
- **Days 29 to 31** do not occur in every month. What happens in a shorter month (falling back to the last day, or skipping the month) is the schedule's rule, not the picker's. The picker states it under the grid, in text the owner supplies ("In shorter months, the last day"). It shows the note when 29, 30 or 31 is chosen, so the person choosing learns the rule at the moment it applies.
- **Its summary** reads as an ordinal ("15th", "Last day") through `Intl.PluralRules` with `type: "ordinal"`, translated at the model→view boundary like any label.

## What exists to build on

- **Options nodes** (`SvOptionsNode` / `SvOptionNode`, `node/fields/subclasses/options/`). This is strvct's field for picking one or several values from a set of items (`{ label, subtitle, value }`). It builds a temporary `SvOptionNode` cell per item, marks the picked ones, and writes the pick to the target slot. The items can come from a closure (`validItemsClosure`) that is re-read each time the field is opened, and the cells are rebuilt only when the items differ. It is already the general "choose from a computed set" piece; what it lacks is a grid layout.
- **The wrapping grid** (`SvTilesView_grid`, Plans/Tile Container Views). A node that answers `nodeChildrenLayout()` `"grid"` has its subnodes laid out as cells, each at least `nodeChildrenTileWidth` wide, as many per row as fit. Arrow keys already move in two dimensions, and a cell is the child's ordinary tile, so selection and theming carry over.
- **The date nodes** under `node/fields/subclasses/date/`: `SvDateNode` → `SvYearNode` → `SvMonthNode` → `SvDayNode`, drilled as lists. The year list is fixed (`startYear` 2000, `yearRange` 20).

## The shape: options laid out as grids

Every picker in this plan is the same thing: **an options node whose cells are laid out as a grid.** The day of the month, the weekday of the month, the days of a month, the months of a year and a block of years differ only in their items and their column count. So the work goes into the shared pieces, and each picker is a small configuration of them. The same pieces serve uses that are not calendars at all: a palette of swatches, a keypad, a set of dice, any enumerated slot better shown as a block than a list.

### Temporary cells, stored values

Only the picked value is stored: a number, kept in the owner's slot. The cells are temporary nodes, built when the picker is first opened and never stored. A picker that is never opened costs nothing.

- **Choosing is an action.** A tap on a cell picks it; the options node writes the value to the target slot, which is the one stored change and goes through the normal save path.
- **The pick changes in place.** When the value changes, only the old and new cells' picked state changes (and their look, through `themeClassName`); the cells stay the same objects, so their tiles stay and keyboard focus is kept. Today `SvOptionsNode.setupSubnodes` rebuilds every cell when either the items or the picks differ; it should rebuild only when the items differ and otherwise call `syncPicksToSubnodes`. This is a fix to the shared node, so every options field gains it.
- **Headless.** Because the picker is model nodes, a test can open the field, pick the cell for 15 and check the slot, with no DOM.

### A full date is a tree, computed lazily

A full date is reached in levels: a block of years, a year, a month, a day. Those levels are a tree, so the picker models them as one: a node per level, each computing its children from its own number when it is first opened, all of them temporary.

```
years window (one position: the block shown)      temporary
 └─ 2026                                           computed from the block
     └─ December                                   computed from the year
         └─ 1 … 31 (with weekday headers, blanks)  computed from the month
```

- **Only the levels opened exist.** Opening December builds its days; nothing builds the other months' days. Closed levels have nothing pointing to them and are collected; they were never stored, so there is nothing to clean up.
- **The top level is a window.** It is the one place with a position (the block of years shown), and previous and next move it. Below it everything is drill-in, so any year is reachable without a list of years, which replaces `SvDateNode`'s fixed twenty-year list.
- **Previous and next month** move to the neighbouring month node, built on demand like any other.
- **Marking days** (a later need, such as "a game on this day") asks the app about only the days of the months opened.

The day-of-month and weekday-of-month pickers are not trees: "the 15th" and "the first Saturday" belong to no month, so each is one level of fixed items.

### The UI chooses the presentation

The nodes say what they are, never how to draw them: "my children form rows of 7", "I am a calendar", "my children are levels to drill into". Each user interface picks a presentation for that, by platform and room:

- **A desktop or tablet** shows each level as a grid: the month's days in rows of 7, and zooming out and back in as the conventional picker does (opening the month's title shows the year's months as a 3×4 grid).
- **A watch, or any narrow column,** shows the same tree as Miller columns (strvct's own column navigation): years, then months, then days, as short lists. No grid is drawn, and nothing in the model changes.
- **Another UI** (a terminal, a voice UI, a native wheel picker) reads the same nodes and roles and draws them its own way.

This is the hint rule applied: the grid hint and the role hint are requests the view may decline. `SvTilesView_grid` already declines one when it cannot honour it (in a horizontal row, or nested inline), and it falls back to the ordinary tiles; a narrow-width fallback, or a whole UI that never draws grids, is the same decision made by the view. The model must not ask how wide the screen is.

## Design

### 1. A fixed column count: `nodeChildrenGridColumnCount()`

A new hint on `SvViewableNode`, read by `SvTilesView_grid`. It defaults to 0, which keeps today's "as many as fit". A positive number gives exactly that many columns of equal width (`repeat(n, minmax(0, 1fr))`); `nodeChildrenTileWidth` is not a minimum there, since a fixed row length has to fit the column it is in. The hint names a role (this collection has a fixed row length), not a calendar. Arrow-key navigation reads the row length from the computed columns already, so it needs no change.

### 2. Options as a grid

`SvOptionsNode` gets slots for its layout (`childrenLayout`, `childrenGridColumnCount`, `childrenTileWidth`) that it answers the hints with, so any options field, a calendar or not, can be shown as a grid by configuration. The item dictionary gains two optional keys, read by `SvOptionNode`:

- **`isLabelOnly`**: a cell that cannot be picked (a weekday name above a month, a blank before the 1st). The option node answers `nodeIsLabelOnly()` (a new hint on `SvViewableNode`); its tile is not selectable and carries `data-label-only`, the grid draws it plainly, and the arrow keys do not land on it. A label is never a valid value or the default.
- **`spansRow`**: a cell that fills the rest of its row ("Last day"), through a cell hint the grid reads. CSS needs both ends for that (`grid-column: 4 / -1`; an end of -1 alone just takes the last column), so the grid computes the start column from the cell's index and the column count, without measuring.

And the container's accessibility role, from decision 2: a node hint, `nodeChildrenAriaRole()` (on `SvTitledNode`), read by the tiles view in place of its fixed "list". Options nodes answer `"listbox"`, which is what their `role="option"` tiles need (they were in a "list" before). **The calendar pickers stay listboxes for now:** `role="grid"` requires `role="row"` elements around each week, and the tiles are direct children of the grid, so a month's grid role waits until the month grid (step 5) can group its rows.

Option cells in a grid are drawn compactly: no list-row minimum height, the label centered, and the pick shown as the cell's look (`--sv-selection-active-bg`) rather than a check mark.

The pick now changes in place: `setupSubnodes` rebuilds the option nodes only when there are none or the items changed, and otherwise calls `syncPicksToSubnodes`.

### 3. The day of the month: `SvDayOfMonthField`

An options field with 32 fixed items (1 to 31, then "Last day" with `spansRow`), 7 columns and the grid role. It adds only what is specific to it:

- the value's form (1–31, or -1) and its check;
- the ordinal summary ("15th", "Last day");
- the short-month note (`shortMonthNote`), set by the app, shown as a second line of the field's summary when 29, 30 or 31 is picked;
- how a slot opts in: `slot.setFieldInspectorClassName("SvDayOfMonthField")`, with the slot's type left as `"Number"`. (A slot type of "DayOfMonth" was planned, but a slot's type also validates its values, and a number is not a "DayOfMonth".)

### 4. The weekday of the month: `SvWeekdayOfMonthField`

Groups often meet on a weekday of the month rather than a date: "the first Saturday", "the last Friday". This form must be supported; it follows the day-of-month picker rather than shipping with it.

- **The value** is an ordinal and a weekday: 1 to 4 for the first to fourth, -1 for the last, and a weekday (Monday to Sunday). This is iCalendar's `BYDAY` with an ordinal (`1SA`, `-1FR`), again so a schedule exports unchanged.
- **The picker** is two options fields, not the day grid: which (first, second, third, fourth, last) and which weekday (in the locale's week order and with its names), as plain lists.
- **Its summary** reads "1st Saturday", "Last Friday", translated.
- **A monthly schedule chooses one form or the other.** Which form, and the switch between them, belong to the app's schedule; strvct supplies the two fields (`SvDayOfMonthField`, `SvWeekdayOfMonthField`) and their values.

As built (2026-12-10):

- **The value is one String**, `"1SA"` or `"-1FR"`, in a slot of type `"String"` that opts in with `slot.setFieldInspectorClassName("SvWeekdayOfMonthField")`. A schedule stores one thing, and it exports as written.
- **The field is a node with two options grids that target the field itself.** It answers `ordinal()`/`setOrdinal()` and `weekday()`/`setWeekday()` by reading and rewriting the slot's string, so it holds no state of its own, and the grids are plain `SvOptionsNode`s with the shared grid layout. Picking one part while the value is unset takes the other part's first item ("1SA" from Saturday alone).
- **Two plain lists** (changed 2026-12-11, Steve): "1st" … "4th", "Last" and "Monday" … "Sunday", as ordinary options lists. They were first two grids with short labels ("2nd", "Sat"), but five or seven choices gain nothing from a grid, and full weekday names clipped in its cells. The ordinals were briefly full words ("First"); numerals read faster. Grids stay for the day of the month, where 31 numbers read as a calendar.
- **Week start is configuration for now**: `firstWeekday` ("MO", iCalendar's default, or "SU"), set by the app. Deriving it from the locale waits for step 5, which needs it for the month grid anyway; `SvI18n` holds a language, not a region, so it cannot answer that yet.
- **The field posts no update when it syncs.** It is a subnode of its target, so an update would bubble to the target and come back as another sync. The first browser run caught that loop; the headless test cannot.

### Theming the pickers

A theme styles the pickers through tokens and selectors; no view code. Built 2026-12-11.

| Element | Selector |
|---|---|
| One field's grid | `[data-node-type="SvDayOfMonthField"]`: every list carries its node's type (an attribute, so a rule for the field's own tile, `.SvDayOfMonthField`, does not also match its list) |
| Any picker grid | `.SvGridTiles[role="listbox"]` |
| A cell | `[role="option"]` |
| One option | `[data-option-value="-1"]` ("Last day"), `[data-option-value="15"]`: set for numbers and short strings |
| The pick | `[aria-selected="true"]` |
| The keyboard cursor | `:focus-visible` (shown only while the keyboard is in use) |
| Cells on the outer edge | `[data-grid-top]`, `[data-grid-left]`, `[data-grid-right]` |

| Token | Default | Meaning |
|---|---|---|
| `--sv-option-grid-rule` | `--sv-hairline` | the lines between cells |
| `--sv-option-grid-edge-rule` | the rule | the outer top, left and right lines (`transparent` to use the column's own) |
| `--sv-option-grid-margin` | `6px` | the margin around the grid (`0` with the above to run flush) |
| `--sv-selection-active-bg` | theme | the pick's fill |
| `--sv-focus-ring-color` | `currentColor` | the cursor's outline |

For example, "Last day" in italics in the day-of-month picker only:

```css
[data-node-type="SvDayOfMonthField"] > [role="option"][data-option-value="-1"] { font-style: italic; }
```

### 5. A full date: `SvCalendarDateField`

A new field, opted into with `setFieldInspectorClassName("SvCalendarDateField")` as in steps 3 and 4, whose picker is the lazy tree above: a window of years, then a year's months, then a month's days. `SvDateField` and its fixed year → month → day lists stay as they are, so nothing already stored changes (decisions of 2026-12-12, below).

**The value is a calendar date, not a moment.** It is a String, `YYYY-MM-DD`, with no time zone, so the 3rd is the 3rd wherever it is read. `SvDateField` stores a timestamp of local midnight, which can read as the day before in another zone; that is right for a moment (when a transaction happened) and wrong for a date (the day a game is planned). Every `Date`-typed slot in strvct and the app today is a moment (transactions, tile and tool-call times), and nothing uses `SvDateField`, so the new field changes no stored value. Like the other pickers, the format is iCalendar's (`DATE`, RFC 5545, written with dashes as ISO 8601).

**The levels are columns.** Each level is an options node, laid out as a grid where the UI draws grids:

```
Years 2016–2027        2026                   December 2026
 [ Earlier years   ]    Jan  Feb  Mar          Mo Tu We Th Fr Sa Su
 2016 2017 2018         Apr  May  Jun              1  2  3  4  5  6
 2019 2020 2021         Jul  Aug  Sep           7  8  9 10 11 12 13
 2022 2023 2024         Oct  Nov  Dec          14 15 16 17 18 19 20
 2025 2026 2027                                21 22 23 24 25 26 27
 [ Later years     ]                           28 29 30 31
 [ Today           ]
```

- **No zoom of its own.** On a wide screen the three levels sit side by side as Miller columns, so "zooming out" to the year or the block of years is looking one column to the left. On a narrow screen the columns compact as every strvct column does, and going up a level is Escape or the breadcrumb. The picker needs no animation and no mode, and an arrow key moves between levels as it moves between any columns.
- **The years window** holds 12 years, three to a row, starting on a multiple of 12 around the current value (or today, when unset). "Earlier years" and "Later years" fill their rows and move the window by 12 in place, so any year is reachable with no fixed `startYear`. "Today" picks today's date. These three are actions, not values: they act and nothing is picked.
- **A year** shows its 12 months, three to a row, with names from `Intl.DateTimeFormat` (short where the column is narrow, which the view decides).
- **A month** shows a header row of weekday names (label-only cells), blanks before the 1st (label-only and empty), then the days, seven to a row: an options grid with the `grid` role. The week starts on the locale's first day (`Intl.Locale` week info, or by region where the platform lacks it). There are no previous and next month cells: the year's months are the column to the left.
- **A narrow column.** Where seven cells do not fit at their minimum width, the grid hint is declined and the days are a list, as `SvTilesView_grid` already does. The model does not ask the width.
- **Only the levels opened exist.** Opening December builds its days; nothing builds the other months'. Nothing in the tree is stored except the value.

**The short-month helpers.** "The 31st" or "the last day" has to become a real day for a given month before a schedule can use it. The rule for a short month is the schedule's, so the helpers take it:

- `SvDayOfMonthField.dayInMonth(value, year, month, rule)`: the day number for that month, or null. `-1` is the month's last day. A day past the end gives the last day for `rule` `"clamp"` and null (skip the month) for `"skip"`.
- `SvWeekdayOfMonthField.dayInMonth(value, year, month)`: the day number of "the 2nd Monday" or "the last Friday" in that month. Every month has at least four of each weekday and a last one, so this is never null.

Both are static, pure and headless. They stay Gregorian (see step 6).

**As built (2026-12-12).** `SvCalendarDateField` (the years window), `SvCalendarYearNode`, `SvCalendarMonthNode` (an `SvOptionsNode` whose target is the field, through `date()` / `setDate()`) and `SvCalendarWindowAction` (the three buttons, an `SvActionField` that fills its row), in `fields/subclasses/calendar/`; `tests/headless/TestCalendarDateField.js` (47 checks). Seen in Chromium and WebKit at 1300 and 390 px wide with `?thrash=1`: no forced layouts from the picker.

- **Months by short name** ("Sep"): a full "September" clipped in a third of a column. The breadcrumb reads "2026 › Dec".
- **Where the pick is:** a year's subtitle names the picked day ("Dec 24") and a month's its ordinal ("24th"), so the window and the year show the way to it.
- **The blanks** before the 1st are a no-break space, so they have a line's height and the row's rules line up.
- **On a phone** a pick steps back to the year after a moment, as single-pick options already do there (`SvOptionNodeTile.maybeAutoPopAfterPick`).
- **A cleared pick** follows the slot, as in step 3: a second tap clears a nullable date and keeps one that cannot be null.

### 6. A hook for other calendars

The items come from questions about the calendar: how many days a month has, how long a week is, what the names are. If those go through a small calendar protocol, with the Gregorian calendar via `Intl` as the only implementation, an app with a different calendar (an invented world's, say: 30-day months, ten-day weeks, festival days between months) gets correct grids without a view change. Plan the protocol's shape with step 5, and do not build a second calendar until an app needs one.

**As built (2026-12-12).** Three pieces in `fields/subclasses/calendar/`:

- **`SvCalendarProtocol`**: what a calendar answers. Weeks: `weekdayCodes()` (their count is the week's length), `weekdayName(code, style)`, `weekdayCodeOf(year, month, day)`, `defaultFirstWeekday(localeTag)`. Months: `monthsInYear(year)`, `daysInMonth(year, month)`, `monthName(month, style)`. Dates: `todayParts(now)` (null for a calendar with no mapping from real time) and `summaryForParts(parts)`. Dates are `{ year, month, day }`, numbered from 1.
- **`SvCalendar`**: the base class, with what follows from those answers for every calendar: the week's length and offsets, whether a day exists, and reading and writing `YYYY-MM-DD` values. A calendar subclasses it and declares the protocol with `addProtocol`, which refuses one that is missing a method and names it.
- **`SvGregorianCalendar`**: the one implementation, a singleton, through `Date` and `Intl` (the arithmetic that step 5 first put in `SvCalendarDateField`).

`SvCalendarDateField` gains a `calendar` slot (configuration, not stored; null is the Gregorian calendar). The years window, a year's months and a month's grid all ask it, so a month's column count is the calendar's week length, and "Today" is left out where the calendar has no today. A date is written in the same `YYYY-MM-DD` digits in every calendar.

- **Festival days between months** are not a separate idea: a calendar gives them a short month of their own, and its weekdays carry on through it.
- **The day-of-month and weekday-of-month pickers stay Gregorian.** Their values are iCalendar's (`BYMONTHDAY`, `BYDAY`), which name the seven Gregorian weekdays and assume months of at most 31 days, and their short-month helpers ask `SvGregorianCalendar`. Another calendar would need its own forms of those values. The day of the month would be cheap to generalize (its cells to the calendar's longest month), and is left until an app asks.
- **Tested** in `TestCalendarDateField` (57 checks): the Gregorian calendar conforms; a calendar missing methods is refused; and an invented calendar (weeks of ten days, three 30-day months and a 5-day festival month, no today) draws ten to a row under its own weekday names, its own month names and summary, no "Today", and refuses dates it lacks. The browser picker is unchanged in Chromium and WebKit, wide and narrow, with no forced layouts.

## Out of scope

Events calendars (week and day views, timed events, overlaps, dragging), date ranges, times and time zones, and editing recurrence rules. The app that schedules owns the rule. strvct supplies the parts of it a person picks.

## Steps

1. **Done 2026-12-10.** **`nodeChildrenGridColumnCount()`** in `SvViewableNode` and `SvTilesView_grid`, with a headless check that the hint is read and a look in the browser at 7 columns in a narrow and a wide column.
2. **Done 2026-12-10.** **Options as a grid**: the layout slots on `SvOptionsNode`, `isLabelOnly` and `spansRow` items, the role hint, and the pick changing in place instead of rebuilding. A headless test: an options grid keeps its cells across a pick and rebuilds them when its items change.
3. **Done 2026-12-10.** **`SvDayOfMonthField`**, opted into with `setFieldInspectorClassName`, the ordinal summary and the short-month note. A headless test covers the value, the last day, the summary in two locales and rejection of 0 and 32. Then try it in the first app that needs it.
4. **Done 2026-12-10.** **`SvWeekdayOfMonthField`**, opted into with `setFieldInspectorClassName` (not a `WeekdayOfMonth` slot type, for the reason in step 3), and its summary, with the same kind of headless test.
5. **Done 2026-12-12.** **`SvCalendarDateField`** (design 5): the `YYYY-MM-DD` value, the years window with earlier, later and today, the year's months and the month's days computed lazily, the locale week start, and the two short-month helpers. Headless tests: picking down the tree sets the value; the window moves by 12; a month starts on the right weekday in two locales (Monday and Sunday first); February in a leap year; the helpers for the 31st and the last day in February and April under both rules, and "the 5th" never being asked of the weekday form. Then a look in the browser, wide and narrow (Chromium and WebKit, `?thrash=1`).
6. **Done 2026-12-12.** **The calendar protocol**, Gregorian only: `SvCalendarProtocol`, `SvCalendar` and `SvGregorianCalendar`, with the date field drawing through it and a headless check with an invented calendar.

## Decisions (Steve, 2026-12-09)

1. **The weekday of the month** ("the first Saturday") is wanted and must be supported, as the step after the day-of-month picker rather than with it (design 4).
2. **The grid role comes from a node hint.** The wrapping grid stays `role="list"` by default; a node that is a calendar says so through its own accessibility-role hint, and screen readers then announce it by row and column (`role="grid"`). The column count stays purely about layout, so a seven-column keypad is still a list.
3. **"Last day" is a cell after the 31st**, filling the rest of its row, so it is chosen like any day and reached with the arrow keys. Filling the row needs the cell to span from its own column to the end of the row (`grid-column: <start> / -1`, the start computed from its index): a cell hint read by the grid, named for the role.

## Decisions (Steve, 2026-12-12)

Steve accepted the recommendations for step 5:

1. **Store calendar dates, as a new field.** `SvCalendarDateField` stores `YYYY-MM-DD`; `SvDateField` and every existing `Date` slot keep their timestamps, so the change touches no stored data.
2. **No separate zoom.** The levels are Miller columns side by side where there is room; looking one column left is the zoom.
3. **Narrow screens use what exists.** The columns compact as all columns do, and a column too narrow for seven cells shows the days as a list.
4. **Years come twelve at a time,** with "Earlier years", "Later years" and "Today", so no year range is fixed.
5. **The short-month helpers come with step 5,** taking the schedule's rule (`"clamp"` or `"skip"`) rather than choosing one.

## Design history

- **2026-12-09, proposed** (Steve, Claude). Prompted by a wish for a conventional calendar tile view to inspect and pick dates. The first use is the day of the month for a monthly event. Proposed: build on the existing wrapping grid with a fixed column count rather than a calendar view class; a day-of-month value in iCalendar's form; keep events calendars out of scope; and leave a calendar-system hook for later.
- **2026-12-09, questions settled** (Steve): the weekday-of-month form later but definitely supported; the grid role from a node hint, not from the column count; "Last day" as a cell after the 31st.
- **2026-12-09, shared core** (Steve, Claude): to share as much code as possible across uses, every picker is an options node (`SvOptionsNode`) laid out as a grid: temporary cells built from items, the picked value the only stored state, positioned pickers (a month, a year, a block of years) computing their items from a position, and zooming between them. Replaces the separate day-of-month node classes proposed first.
- **2026-12-10, steps 1–3 built** (Claude, at Steve's go): tests `TestTilesViewGrid` (fixed columns, the spanning cell's column, label cells skipped, the container role) and `TestDayOfMonthField` (made through `Slot.newInspectorField`; picks write the slot and move in place with the same option nodes; ordinals; the note; valid values; label items), and checked in a browser in a minimal strvct app: 7 columns, "Last day" from the 4th column to the row's end, a click and the arrow keys with Enter pick and update the summary, no forced layouts while picking. Differences from the plan: the slot opts in with `setFieldInspectorClassName`, not a slot type; the calendar pickers are listboxes until rows exist for `role="grid"`; a fixed column count does not use `nodeChildrenTileWidth` as a minimum.
- **2026-12-11, arrows in a picker** (Steve): left and right step through a picker grid's cells in reading order, wrapping between rows, as in a calendar; left from the first cell goes back a column, right from the last stays, Escape goes back from anywhere. Up and down move by row. Decided for later, not built: a grid whose cells open columns (a month of sessions, each day with details) would wrap the same way, with Enter going into the selected cell's column (Enter "acts on the cell": picks in a picker, goes in elsewhere); it waits for the first such grid, since it would change how image grids are entered.
- **2026-12-11, clearing a pick** (Steve): a second tap on a picked date chose the 15th: the option was unpicked, null written, and the non-nullable slot fell back to its initial value. Now a second tap on the pick clears it only where the slot accepts null (the cell unfills, the summary reads "No selection"); where it does not, the pick stays. A visible "No selection" option was tried first and dropped the same day: no pick is the empty state. Also: cells after a row-filling cell are placed, and reached by the arrow keys, by where they are rather than by their index; option labels are centered exactly; the outline means only "the keyboard cursor is here": it follows the arrow keys onto every cell, the pick included, and a click or tap shows none (`:focus-visible`), while the cursor no longer fills its cell like a pick; picker grids are ruled, with an option to drop their outer lines.
- **2026-12-10, step 4 built** (Claude, at Steve's go): `TestWeekdayOfMonthField` (made through `Slot.newInspectorField`; the two grids and their items; picks write the slot keeping the other part; the slot moving both picks with the same cells; an unset value; a Sunday week start; summaries and valid values), and checked in a browser at 1100px and 390px: Last then Friday reads "Last Friday", no page errors. Its forced layouts (one per click) all come from `SvRightEdgePanGestureRecognizer` measuring the column under the pointer, which every app has, not from the pickers.
- **2026-12-09, the UI chooses** (Steve): the presentation may differ by UI; a watch may want Miller columns instead of a grid. So a full date is modeled as a lazy tree of levels (years window, year, month, day) rather than one picker with a position, the nodes give roles only, and each UI draws grids, columns or its own picker from the same nodes.
- **2026-12-12, steps 5 and 6 built** (Claude, at Steve's go): the date picker with the recommendations accepted that day, then the calendar protocol, which moved step 5's Gregorian arithmetic into `SvGregorianCalendar`. The day-of-month and weekday-of-month pickers stay Gregorian because their iCalendar values are. The plan is complete.
