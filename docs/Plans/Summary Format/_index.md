# Summary Format Templates

Status: **phase 1 (template rendering) implemented 2026-08-06; phase 2 (structured editing UI) planned, not started.**

## Motivation

Slot/node summaries were composed from four interacting knobs on `SvSummaryNode`: a `summaryFormat` enum (`"none" | "key" | "value" | "key value" | "key: value" | "value key"`), `hasNewLineSeparator`, `hasNewlineBeforeSummary`/`hasNewlineAfterSummary`, and a `nodeSummarySuffix` magic value (`"newline"` → `<br>`). Expressing anything outside the enum (e.g. `foo {value} ({key})` with a trailing parenthetical) was impossible, and the knobs interact non-obviously.

## Design: one template string

`summaryFormat` becomes a freeform **template** using `{key}` / `{value}` tokens:

```
"{key}: {value}"          → "Health: 10"
"foo {value} ({key})\n"   → "foo 10 (Health)\n"
```

- **Explicit `{}` delimiters** (not bare `key`/`value` words): unambiguous in both directions, literals may contain the words "key"/"value", and the future structured editor can parse any template back losslessly.
- **`\n` escape**: the two-character sequence `\n` in a template renders as a newline (typeable in a single-line inspector field).
- **Single-pass tokenization** (`split` on the token pattern), never chained `.replace` — inserted data is never re-scanned, so data containing `{key}`/token-like text cannot inject.
- **Rendering lives in `SvSummaryFormat`** (`strvct/source/library/node/nodes/SvSummaryFormat.js`), a small value object: `fromString()` (cached), `apply(key, value)`. `SvSummaryNode.summary()` delegates to it.

### Legacy compatibility (no migration)

The six enum strings are mapped to templates **at read time** — stored data and all ~350 call sites are untouched:

| stored value | template (plus `hasNewLineSeparator` fold) |
| --- | --- |
| `none` | `""` |
| `key` | `{key}` |
| `value` | `{value}` |
| `key value` | `{key} {value}` (separator `\n` when the legacy boolean is set) |
| `key: value` | `{key}: {value}` / `{key}:\n{value}` |
| `value key` | `{value} {key}` |

`hasNewLineSeparator` only participates in this legacy fold; it is ignored for native templates (write the `\n` into the template instead). `hasNewlineBeforeSummary` / `hasNewlineAfterSummary` **remain live** as node-level wrappers applied outside the template — `newFieldForSlot` sets the after-newline on every generated field and those fields are transient (not stored), so the wrappers are load-bearing app-wide; folding them into templates is deferred to phase 2 cleanup.

### Deliberate deviations from the design discussion

1. **Empty-token rule is "first token required", not "any token empty hides".** Legacy `"key value"` renders the key even when the value is empty — inspector fields with empty values rely on this to keep showing their label. Parity wins: the summary hides iff the template's *first* token resolves empty; later empty tokens render as empty strings. (The stricter rule would have blanked field labels across the app.)
2. **Duplicate tokens are allowed at render time** (each occurrence substitutes; single-pass, so it's safe). Non-repetition only matters for phase 2's five-part decomposition, which will normalize or reject duplicates when it arrives.

### validValues removed from the slot

Freeform templates require dropping `setValidValues` from the `summaryFormat` slot: the options-field machinery **silently coerces off-list values back to the init value** (this erased the theme-token state colors — see the Uo Theme plan's selection-highlight postmortem). The inspector field becomes plain text.

## Phase 2 (planned, structured editing — parse-back)

Captured from design discussion 2026-08-06, to be planned in detail later:

- Since each token appears at most once, every template decomposes canonically into five parts: `literal-before, tokenA, literal-between, tokenB, literal-after`. The structured editor is a field-node projection over those parts.
- Convenience widgets (separator picker, wrap-in-parens/brackets toggles, newline-count pickers) are **preset-pattern lenses with custom fallback**: they read by pattern-testing the flanking literals against a declared preset vocabulary, display "custom" on no match, and write by idempotent rewrite. Open text fields remain ground truth; nothing but the template string persists.
- Hazards already identified: projection slots must tolerate off-list values (the validValues coercion trap), and preset-stripping must consult a bounded wrapper vocabulary.
