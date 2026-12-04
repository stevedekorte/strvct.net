---
subtitle: Framework-owned boot progress UI, app-customized via CSS variables — fonts, bar geometry, and colors override a default that lives in strvct instead of copy-pasted host-page boilerplate
completion: 90
---
# Boot Loading View

How the strvct boot progress bar (title, bar, subtitle shown while resources load) gets a clean customization surface: the **framework owns the default look**, and an app overrides just the knobs it cares about — fonts, bar height/width, corner rounding, colors — with a small CSS declaration. Unset knobs keep the default.

> Status (2026-11-02): **implemented and in use; on prod.** Since 2026-07-04: `app.html` matches the landing page instead of HoeflerTitling — Cormorant Garamond, warm ink, antique-gold 2px square bar, 12em wide (`b6bf9cf61`, 2026-07-04); the view closes on the first navigation render rather than app init (`eaec60def`, 2026-07-08); a token cleanup replaced the `--sv-boot-*` reads with literals and Steve saw the deployed boot screen lose its style, so the reads were restored (strvct `c35a2769`, app `84c868ef2`, 2026-08-09) — which also settles the visual check on a deployed build; the window error panel got its own `--sv-boot-panel-*` tokens (strvct `2c34d3bb`, 2026-09-30); a browser without IndexedDB (Safari Lockdown Mode) gets a message in the loading view instead of a stack trace (strvct `285edc4e`, 2026-10-27). The Deferred items below are still deferred.

> Earlier status (2026-07-04): **implemented** (strvct `576771c8`, app adoption `359b9810`). `SvBootLoadingView` injects framework-default markup when the host page provides none, styled via `--sv-boot-*` CSS custom properties; Uo's `app.html` dropped its copy-pasted boilerplate and declares HoeflerTitling (preloaded, `font-display: block`). Fill width is percentage-based so geometry customization can't break the fill math. Pending: visual verification on a deployed build.

## The problem

`SvBootLoadingView` (a boot file — it runs before the framework, themes, or app code exist) only *found* elements by id; the actual markup and all its inline styles lived **copy-pasted in every host page** (`app.html` and any other booting page). Consequences:

- There was no "default style" in the framework at all — the default was whatever your copy of the boilerplate said.
- Customizing meant editing raw inline styles in HTML, per page.
- The bar fill math (`width = 10 × ratio em`) silently assumed the boilerplate's `8em` track — change the geometry and the fill overflows.

## The design: framework default + CSS custom properties

Two pieces:

1. **strvct owns the markup.** `SvBootLoadingView.createElementIfAbsent()` injects the standard structure (title / bar track / fill / subtitle) plus a `<style>` block when the host page has no `#loadingView`. A page that *does* provide one is used untouched (legacy path, zero migration pressure). Injection runs at most once and never after close, so late `setTitle`/`setBarRatio` calls can't resurrect a dismissed view.
2. **Every visual knob is a CSS custom property with the default as its fallback** — the platform-native mechanism for exactly the "override if declared, default otherwise" contract:

| Variable | Default | Controls |
| --- | --- | --- |
| `--sv-boot-font-family` | `sans-serif` | title + subtitle font |
| `--sv-boot-text-color` | `white` | title + subtitle color |
| `--sv-boot-bar-width` | `8em` | track width |
| `--sv-boot-bar-height` | `0.5em` | track + fill height |
| `--sv-boot-bar-radius` | `0.25em` | corner rounding (`0` = square) |
| `--sv-boot-bar-color` | `white` | fill color |
| `--sv-boot-bar-track-color` | `#666` | track color |

An app's entire customization is a declaration anywhere in its host HTML:

```html
<style>
:root {
    --sv-boot-font-family: 'HoeflerTitling', serif;
    --sv-boot-bar-radius: 0;      /* square edges */
    --sv-boot-bar-height: 2px;
}
</style>
```

**Why CSS variables over a JS config object** (`window.SvBootTheme = {…}`): no ordering guarantees needed (declare anytime, even after render — it restyles live), inspectable in devtools, fallback semantics built into `var()` rather than merge logic to maintain, and it matches the customization idiom the rest of the view system already uses (nodes defining CSS variables applied to views).

## The font wrinkle (and Uo's resolution)

A custom `font-family` only renders during boot if the font is **available during boot** — and strvct's own font resources ride the CAM bundle, registered too late. The resolution costs nothing: the host page declares its own `@font-face` + `<link rel="preload" as="font" crossorigin>` in `<head>`. Uo's fonts were already served as direct URLs (`app/styles/fonts.css`), so the boot-time declaration hits the same URL and the browser cache absorbs the "duplicate" load entirely. `font-display: block` on the boot face — briefly-invisible text beats a fallback font that swaps mid-progress.

## Host-page lifecycle consequence

Boot scripts are ES modules (deferred), so the injected loading view now **appears after `DOMContentLoaded`** rather than existing from first parse. Any host-page logic keyed on the loading view (Uo's loading-shell fade, which uses `#loadingView` removal as the boot-complete signal) must watch for *appear-then-remove*, not just remove. `app.html`'s watcher was reworked accordingly, with a failsafe timeout so a stalled boot never traps the user behind the shell.

## Deferred

- **Vertical/layout customization** (bar position, panel size) — the same mechanism extends one variable at a time when wanted.
- **Migrating other host pages** — any remaining pages with their own boilerplate keep working via the legacy path; delete their markup opportunistically.
- **A strvct-side theme registry** for boot UI is deliberately NOT planned — CSS variables are the whole interface; anything richer belongs to the post-boot theme system.
