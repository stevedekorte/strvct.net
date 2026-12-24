# Accessibility Testing & Tuning

Validating and refining the framework's ARIA implementation across screen readers, devices, and applications.

**Status:** ongoing; checked against the code 2026-11-23. **Built 2026-11-23:** the [navigation announcements](#navigation-announcement-mechanism), and the breadcrumb bar's `aria-current="location"` put back (it was lost when the bar became `SvBreadCrumbsView` on 2026-06-12). Both are checked in Chromium by `tests/e2e/navigation-announcements.spec.js` in the app repo, which reads the live region's text and attributes. **Not yet heard with a screen reader**: a pass with VoiceOver is the next check. What this plan waited on is done: [Browser Cleanup](../Browser%20Cleanup/) is built and its compaction coordinator released (2026-11-22). **Order:** the VoiceOver check of the announcements; the automated checks ([built 2026-12-23](#automated-regression-testing)); then the manual screen-reader passes, which no longer wait: the first [Tile Container Views](../Tile%20Container%20Views/) grid is built (2026-11-23), with the list role a list has.

## Overview

The core accessibility infrastructure is in place -- ARIA roles, labels, states, landmarks, live regions, focus indicators, and slot-to-ARIA metadata wiring are all implemented in the framework's view classes (see [Accessibility](../../Accessibility/) documentation). What remains is testing that implementation against real assistive technology and tuning behavior for edge cases that only surface during actual screen reader use.

## VoiceOver Testing

macOS VoiceOver is the primary testing target since it's built into the development platform.

- Walk through a representative application with VoiceOver enabled (Cmd+F5)
- Verify that tile navigation announces tile content (`aria-label` from `title()`)
- Verify that field tiles announce their role, label, and current value
- Verify that boolean fields announce as checkboxes with checked state
- Verify that action fields announce as buttons with enabled/disabled state
- Verify that option lists announce as listbox with selected option
- Verify that breadcrumbs announce as navigation with current location
- Verify that `aria-live` regions announce new content (chat messages, status updates)
- Verify that landmark roles provide useful navigation shortcuts (VO+U landmarks menu)

## Tab Key / Screen Reader Interaction

The framework overrides native Tab behavior with a custom `nextKeyView` chain. This may conflict with screen reader conventions.

- Test whether VoiceOver's Tab navigation (VO+Tab) works correctly with `tabindex=-1` tiles
- Determine if the `nextKeyView` chain needs to be suspended when a screen reader is detected
- Investigate `aria-activedescendant` as an alternative to physical focus movement for tile navigation
- Verify that form fields within tiles receive focus correctly when Tab is pressed

## Navigation Announcement Mechanism

The policy: announce programmatic navigation, stay silent on user-initiated navigation.

**Built 2026-11-23.** Every move through `SvBrowserView.navigate(aRequest)` carries a cause, and a model's focus notes are now selected on behalf of a `"program"` request ([Browser Cleanup](../Browser%20Cleanup/#second-pass-built-2026-11-23)). When a browser's path changes, it asks the request behind the change (`SvNavigationRequest.isSpokenToScreenReader()`: true only for `"program"`) and, if so, says the new place's title through `SvLiveAnnouncer`. That is the page's one polite live region (`role="status"`), out of sight but in the accessibility tree. It empties itself and writes the title a moment later, so the same place said twice is heard twice, and a burst of moves is heard as its last.

- Spoken: the app's opening move, a model's `onRequestNavigateToNode`, a focus or focus-and-expand note (a new session opening its chat, a new item opened after an add).
- Not spoken: a tile, key or breadcrumb the user chose, an address typed or Back, a browser settling into its base state.
- **Left:** hear it with VoiceOver, on a Mac and on an iPhone. Check that a polite announcement is not cut off by the focus moving at the same moment, and that a session's opening (several moves in a row) says one useful thing rather than several.

## Cross-Screen-Reader Testing

Different screen readers have different behaviors and ARIA support levels.

- **NVDA on Windows** -- the most popular free screen reader; test with Firefox and Chrome
- **JAWS on Windows** -- the most widely used commercial screen reader
- **TalkBack on Android** -- test with Chrome on Android
- Verify that ARIA roles, states, and properties work consistently across readers
- Document any reader-specific workarounds needed

## Per-Application Adjustments

The framework provides good defaults, but some content needs application-level attention.

- **Alternative text for images** -- the framework can't infer what a picture shows; applications must provide `alt` text for meaningful images
- **Custom views** -- any view that overrides default rendering may need custom ARIA attributes
- **Domain-specific labels** -- where auto-generated slot descriptions aren't clear enough, applications should override `title()` or provide `aria-label` overrides
- **Complex widgets** -- application-specific composite widgets (e.g., dice rollers, map views) need manual ARIA patterns

## Color Contrast Verification

The default dark theme has been reviewed for WCAG 4.5:1 contrast compliance. Remaining work:

- Run automated contrast checks (axe, Lighthouse) against a running application
- Verify contrast ratios for all interactive states (hover, focus, disabled, selected)
- Check contrast in light theme variants if applicable
- Verify that `prefers-contrast: more` media query produces sufficient enhancement
- Ensure information is not conveyed by color alone -- use shape, text, or pattern as reinforcement

## Text Resize Testing

WCAG 1.4.4 requires content to be usable at 200% text size.

- Test with browser zoom at 200%
- Verify that content reflows correctly at 320px equivalent viewport width (WCAG 1.4.10)
- Check that no content is clipped or overlapping at increased text sizes
- Verify that STRVCT's flexbox-based layout accommodates text expansion gracefully

## Focus Management Refinements

- **Focus trapping in modals** -- when a modal dialog is open, Tab should cycle within the dialog
- **Focus restoration** -- drilling out should restore focus to the tile that was drilled into
- **Skip links** -- provide a way to skip past repetitive navigation to main content
- Verify that focus is visible and meets WCAG 2.2 contrast requirements (3:1 against adjacent colors) in all themes

## Automated Regression Testing

**Built 2026-12-23.** `npm run test:accessibility` boots a small app (`tests/accessibility/fixture/`) in headless Chromium, visits six states (a list, a leaf, an empty column, fields, options), and checks each in two ways:

- **The outline a screen reader is given** (roles, names, states) must match `tests/accessibility/expected/<state>.yml`. This catches a lost role or label. After an intended change, rewrite the files with `-- --update` and read the diff.
- **axe-core** reports elements that break an accessibility rule. What it found at the start is listed in `known-issues.json`. A new issue fails the run, and so does a listed one that is gone, so the list only shrinks.

It needs a browser (`npx playwright install chromium`), so it is separate from `npm test`. It does not run in CI: the repo has no test workflow. axe finds only part of what a person with a screen reader would, so the manual passes above still matter.

**Its first find, fixed the same day:** action tiles were announced as links. `SvActionFieldTile` set `button` when created, and each sync replaced it with `SvTile`'s `link`.

### Known issues to work through

| Issue | Where | What it means |
|---|---|---|
| `aria-required-children` | `SvTilesView`, `SvOptionsNodeTile` | A `list` must hold `listitem`s, but the tiles in it are links, groups and buttons. An options tile is a `listbox` with no options in it: they are in the next column. |
| `aria-allowed-attr` | `SvFieldTile`, `SvStringFieldTile` | `aria-readonly`, `aria-required` and similar are not allowed on role `group`. They belong on the element that holds the value. |
| `tabindex` | `SvBrowserView`, `SvTilesView`, `SvTextView` | Positive tab indexes, which override the page's natural tab order. |
| `color-contrast` | tile subtitles; the empty column's "add item" | 3.76 and 2.71 to 1 in the default theme, where 4.5 is the minimum. An app's own theme may differ. |
| `landmark-unique` | `SvStackView` | Each column is a `navigation` landmark with no name, so they can't be told apart. |
| `label-content-name-mismatch` | `SvTitledTile` | The name is the title only, while the tile also shows a subtitle (given as the description). Probably fine as it is. |

The first two affect every list and field, and changing roles changes what is heard, so settle them with a screen reader at hand.
