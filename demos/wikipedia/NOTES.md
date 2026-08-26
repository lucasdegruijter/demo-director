# Wikipedia

Four scenes, ~2 min 15 s of script, English, aimed at a non-technical viewer. Covers the
search box, type-ahead suggestions, getting your bearings on an article, and the sidebar
table of contents. Deliberately left out: editing, accounts, language switching, history
and talk pages, and the mobile layout.

## Environment

Public site, no auth, no local server, so nothing about this demo belongs in
`config.local.json`. `viewPath` is `/wiki/Coffee`; change the article and every selector
below changes with it.

## Selectors, and why these ones

- `#searchInput` only exists **before** the search box is focused. The Vue type-ahead
  replaces the input on first focus: the id goes, `name="search"` goes, and the role
  changes from `searchbox` to `combobox`. Hence `click: { role: searchbox, name: "Search
  Wikipedia" }` followed by a **targetless** `type`, which types at the caret.
- There are two of every search element — one in the header, one in the hidden sticky
  header. Scoping to `#searchform` picks the visible one.
- `#toc-<Section_anchor>` ids come from MediaWiki and are stable per article. Use `> a`
  and `> button`: a bare descendant `a` also matches every subsection link underneath.
- The table of contents starts with its subsections collapsed, which is why `contents.3`
  can expand `Cultivation and production` before `contents.4` jumps into it.

## Layout dependency

`#vector-toc` only renders above roughly 1000px of viewport width; below that Wikipedia
moves it behind a button in the sticky header and the `contents` scene finds nothing.
Verified at 1600x900.

## Live data

The suggestion list comes from a live API, so `#searchform .cdx-menu-item:first-of-type a`
picks whatever Wikipedia currently ranks first for "Coffee". It is Coffee today. Re-run
the dry run before recording.

## Tool fix this demo needed

`src/actions.mjs` referenced `pointAt` and `overlay` but defined neither, so every
`click`, `hover`, `drag`, `card`, `chapter`, `clearHighlight` and `scrim` threw a
`ReferenceError`. Both are implemented now; the fix is not specific to this demo.

Also worth knowing: a bare `- clearHighlight` in a `do:` list parses as a 500 ms wait,
because `normaliseAction` reads any bare string as a wait and `Number("clearHighlight")`
is `NaN`. It reports `ok`, so `--fail-on-warn` never catches it. Write `- clearHighlight:`
with the colon. Same for `hideCard` and `reload`.

## Re-recording

    pnpm run record --demo wikipedia --dry-run --fail-on-warn
    pnpm run vo:record --demo wikipedia
    pnpm run demo --demo wikipedia
