# Actions

An action is one thing that happens on screen. Beats hold a list of them under `do:`,
scenes hold them under `setup:` and `teardown:`.

## Writing them

Three shapes, all equivalent where they overlap. Use the shortest one that fits.

```yaml
- click: "Opslaan"                       # one key, one value
- click: { target: "Opslaan", force: true }
- { type: click, target: "Opslaan", force: true }   # when you need `type` itself
- 800                                    # a bare number is a wait, in milliseconds
- clearHighlight:                        # an action that needs no value; keep the colon
```

That trailing colon matters. `- clearHighlight` without it is a bare YAML string, and
only `reload`, `clearHighlight`, `hideCard` and `zoomOut` are recognised in that form; anything else
is rejected rather than quietly treated as a pause.

## Targets

Anywhere an action takes a target you can write:

| Form | Example | Matches |
| --- | --- | --- |
| plain string | `"Opslaan"` | Playwright's own syntax, so CSS or `text=`, first match |
| `css` | `{ css: "afas-table thead th" }` | a CSS selector, explicitly |
| `text` | `{ text: "Opslaan", exact: true }` | visible text |
| `role` | `{ role: button, name: Opslaan }` | the accessibility tree, which survives restyling |
| `label` | `{ label: "Achternaam" }` | a form field by its label |
| `testId` | `{ testId: save-button }` | `data-testid` |

Prefer `role` and `label`. They break when the app changes meaning, which is when you
want a demo to break, and survive when it changes only its markup.

**`highlight` is the exception.** It resolves inside the page rather than through
Playwright, so it takes a plain CSS string only — no `role`, `label`, `testId` or `css`
object, and no Playwright `>>` chaining. It does walk shadow roots, so a descendant
selector that crosses a shadow boundary works there where `querySelector` would not.

**Every target resolves to its first match, silently.** A selector matching twice is
more dangerous than one matching none, because nothing warns you and the demo may point
at a hidden duplicate. Check the match count in the browser, not just that it matched.

## Options on any action

| Option | Effect |
| --- | --- |
| `optional: true` | failure is expected and silent, reported as `skipped` |
| `timeout: <ms>` | how long to wait for the target |

`optional` always burns its full timeout when the element is absent, so keep those
timeouts short — `{ click: { target: "...", optional: true, timeout: 1500 } }`.

## Navigation

| Action | Value | Notes |
| --- | --- | --- |
| `goto` | url, path, or `start` / `view` | `start` and `view` come from `demo.yaml`. Paths may use `{environment}` and anything under `target.vars`. The adapter gets first refusal, so an app that routes client-side does not reload. |
| `reload` | — | full reload, then the adapter's post-load hook |

## Pointer

All of these move the drawn cursor to the target first, so the viewer sees where the
click came from.

| Action | Value | Options |
| --- | --- | --- |
| `click` | target | `modifiers: [Shift]`, `force: true` |
| `dblclick` | target | |
| `rightclick` | target | |
| `hover` / `moveTo` | target | move the cursor without clicking |
| `drag` | `{ from, to }` | `edgeX` (default 6) picks the drop point inside the target's leading edge |

`force: true` exists for controls that open a tooltip on hover and then swallow the
click underneath it.

`drag` replays real `DragEvent`s rather than moving the mouse, because HTML5 draggables
ignore synthetic mouse input. It works on those; it will not work on a drag implemented
with pointer events.

## Keyboard

| Action | Value | Options |
| --- | --- | --- |
| `fill` | `{ target, text }` | sets a field in one go, no typing animation |
| `type` | `{ target, text }` or `{ text }` | `delay` (default 65ms). Without a target it types wherever focus already is, which is what comboboxes that open their own search box need. `badge: true` shows the text in a key badge as it is typed. |
| `press` | a key, or `{ target, key }` | `"Enter"`, `"Control+A"`. Shows the keys as a badge at the bottom of the page; `badge: false` leaves it out. |

Key badges are on for `press` and off for `type`. `theme.keyBadges: { press, typing }` changes
that for a whole demo, and `badge` on an action overrides both.

Never `press: Escape` to close a menu unless you have checked what the app does with
it. Some apps take it as "close the whole view".

## Waiting

| Action | Value | Options |
| --- | --- | --- |
| `wait` | milliseconds | |
| `waitFor` | target | `state: visible\|hidden\|attached\|detached`, `timeout` (default 30000); beside the key or inside `{ target, state }` |

Prefer `waitFor` over `wait`. A fixed wait is either too short on a slow day or dead air
on a fast one.

## Scrolling

```yaml
- scroll: 400                              # the page, down 400px
- scroll: { target: ".grid", by: 400 }     # an element
- scroll: { target: ".grid", byX: 600 }    # sideways
```

## On-screen chrome

These draw the demo's own overlay, not the app.

| Action | Value | Notes |
| --- | --- | --- |
| `highlight` | `{ target, label }` | draws a ring around the element with the label in a callout beside it. `scrim: true` turns it into a spotlight: everything but the element is dimmed. Stays up until the next beat, or `clearHighlight`. |
| `clearHighlight` | — | also lifts the spotlight |
| `card` | `{ title, subtitle }` or a title | a full-screen card mid-scene, until `hideCard` or the end of the scene. `kind: stat`, `bullets`, `quote` or `compare` with that kind's fields makes it an [information card](scene-schema.md#information-cards). Logged as a `card` event and drawn by the renderer; a dry run draws the title in the page |
| `hideCard` | — | ends it; logged as `hideCard` |
| `chapter` | text | changes the chapter chip |

The callout goes where the page has room for it: above, below or beside the ring, or inside
it when the element fills the screen. The ring and callout follow the element if the page
scrolls underneath them. Colours come from the theme's `accent` and `accent2`.

Scene title cards, captions and the chapter chip are added by `render`, not recorded. A dry
run draws the caption and the chip in the page anyway, so the storyboard keeps its context.
Reach for `card` only when a beat needs one mid-scene. It is not part of the picture either:
a take only notes when it was asked for, with every field you gave it, and `render` draws it
over the window. The page keeps running underneath, and the narration and subtitles carry on.

## Camera

The renderer zooms by itself on clicks, typing and highlights. These ask for a zoom
explicitly. They draw nothing in the page and take no time; the zoom is applied by `render`.

| Action | Value | Notes |
| --- | --- | --- |
| `zoom` | target, or `{ target, scale, duration }` | zoom in on the element. Without `scale` it fills the frame; without `duration` (ms) it holds until `zoomOut` or the end of the beat. |
| `zoomOut` | — | back to the whole page |

```yaml
- zoom: { target: ".totals", scale: 1.8, duration: 2500 }
- zoom: { role: table }
- zoomOut:
```

## Escape hatch

```yaml
- eval: "document.querySelector('.x').scrollIntoView()"
```

Runs in the page. Reach for it last, and preferably not at all: it is invisible to the run
report, which can only tell you that `eval` succeeded, never that it did the right thing.
If you need it more than once, it wants to be a named verb instead — see
[extending.md](extending.md).

## Adapter and demo verbs

This list is not a fixed vocabulary. A demo can add verbs of its own in
`demos/<id>/actions.mjs`, and an adapter can add verbs for its app — the `afas` adapter
adds `pvmInvoke` and `pvmSet`. Both behave like built-ins, report like built-ins, and win
over a built-in of the same name.

An unknown action names what is actually available and where to add more, so a typo tells
you where to look. See [extending.md](extending.md) and [adapters.md](adapters.md).
