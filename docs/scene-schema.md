# The scene file

`demos/<id>/scenes.yaml` is the script. Everything the video does comes from here. It
holds the title and the order of the scenes; each scene is a file of its own next to it.

```yaml
# demos/<id>/scenes.yaml
title: Checkout, end to end
subtitle: Shipped, July 2026

scenes:
  - file: scenes/filter.yaml
  - file: scenes/export.yaml
```

```yaml
# demos/<id>/scenes/filter.yaml
title: Filtering
items: [124, 131]
setup:
  - goto: view
  - waitFor: { role: table }
beats:
  - say: You filter on the column itself now.
    do:
      - click: { role: button, name: Filter }
      - highlight: { target: ".filter-panel", label: "Filter panel" }
    hold: 600
teardown:
  - click: { target: "Close", optional: true, timeout: 1500 }
```

`pnpm run scene:new <id> --demo <demo>` writes such a file and lists it.

A scene file holds exactly one scene and is named after it: `scenes/filter.yaml` is the
scene `filter`. An `id` inside the file is optional and must say the same. The path is
relative to the script. One file per scene is what lets several people, or several agents,
write scenes at the same time — see [parallel.md](parallel.md).

A scene may also be written in full where it is listed, with its own `id`, and the two
forms mix:

```yaml
scenes:
  - file: scenes/filter.yaml
  - id: outro
    title: What it means
    beats:
      - say: Three clicks became one.
```

## Top level

| Field | Meaning |
| --- | --- |
| `title` | the demo's name, large on the intro card |
| `subtitle` | the line under it on the intro card |
| `intro` | the opening card; see [Intro and outro](#intro-and-outro). `false` leaves it out |
| `outro` | the closing recap card. `false` leaves it out |
| `scenes` | in order; this is the order of the final cut. Each entry is `file: <path>`, a whole scene, or an [information card](#information-cards) |

## A scene

One chapter: one title card, one topic. It records to its own video segment, which is
why you can re-record a single scene with `--scenes filter` without touching the rest.

| Field | Default | Meaning |
| --- | --- | --- |
| `id` | the file name; `scene-N` when inline | used for `--scenes`, segment filenames and beat ids. Renaming it re-points every voice clip in the scene. |
| `title` | the id | the card and the chapter chip |
| `card` | `true` | `false` skips the chapter card before the scene |
| `cardSubtitle` | none | a second line on the chapter card |
| `summary` | `cardSubtitle`, else the label of the scene's longest highlight | the one line under the scene's tile on the outro |
| `items` | `[]` | GitHub project item numbers this scene demonstrates, for `coverage` |
| `setup` | `[]` | runs before recording starts, so it is never on camera |
| `beats` | `[]` | |
| `teardown` | `[]` | runs after recording stops. Put anything that undoes a change here, so the next run starts from the same state. |
| `intent` | | what the viewer should take away, for whoever writes the scene. Never shown. |
| `serial` | | `true` marks a scene that changes data another scene uses: never dry-run it next to another one. A note for agents; the tool does not act on it. |

Setup should leave the app exactly where the first beat expects it. If a scene only
works when the one before it ran first, it is not a scene, it is half of one.

## Intro and outro

Cards are drawn when the video is rendered, not recorded, so changing one never means
re-recording. Both blocks are optional: without them the intro shows the title, the
subtitle and the scene titles as an agenda, and the outro lists the scene titles again.

```yaml
intro:
  kicker: Product demo        # small label above the title
  title: Checkout, end to end # default: the script's title
  subtitle: Shipped, July 2026
  agenda: true                # false for none, or a list of your own lines
  hero: true                  # false: no picture of the product beside the title
  durationMs: 6000

outro:
  title: Recap                # default "Recap"; write it in the demo's language
  items: true                 # false for none, or a list of your own lines
  closing: Live for everyone on Monday.
  durationMs: 6400
```

The intro shows the first frame of the first scene floating beside the title. The outro is a
grid of tiles, one per scene, each with a picture taken while the scene's longest highlight
was up, the scene's title and its `summary`. With a list of your own under `items` the outro
is that list instead, and with more than eight scenes it is a list of their titles.

These three cards carry no narration. How they look, and how long a chapter card stays up,
comes from the theme: see [style.md](style.md).

## Information cards

A card that tells the viewer something the app cannot show: a number, a short list, a quote,
a before and after. It is drawn by `render` and never recorded, so adding or changing one
needs no new take.

It goes in the script in one of two places. **Between scenes**, as an entry of its own with a
`kind` and no `setup` or `do`:

```yaml
scenes:
  - file: scenes/search.yaml
  - id: numbers
    kind: stat
    title: Finding an order, before and after
    stats:
      - { value: "2:15 → 0:12", label: from opening the app to the right order }
      - { value: 18×, label: fewer clicks }
    beats:
      - say: Finding an order used to take over two minutes. Now it takes twelve seconds.
  - file: scenes/edit.yaml
```

or **inside a scene**, with the `card` action, where it covers the window until `hideCard`:

```yaml
do:
  - card: { kind: stat, title: While you type, stats: [{ value: 40 ms, label: from keystroke to result }] }
  - wait: 3000
  - hideCard:
```

| Field | Meaning |
| --- | --- |
| `kind` | `stat`, `bullets`, `quote`, `compare`, or `title` for a plain title and subtitle |
| `kicker`, `title`, `subtitle` | the small label, the heading and the line under it. All optional |
| `beats` | card scenes only. Each `say` is narrated and subtitled like any other beat, and the card stays for as long as they take. `do` is ignored |
| `durationMs` | card scenes only: how long a card without narration stays. Default `theme.cards.infoMs` |

A card scene has no chapter card, no number and no tile on the outro; in the chapter list it
belongs to the scene before it. `record` and `dry-run` skip it. Its narration comes from the
same voice as the rest: `vo:*` lists its lines, and `render` synthesises any that are missing.

**`stat`** — one to three figures that count up.

| Field | Meaning |
| --- | --- |
| `stats` | a list of `{ value, label, from }`. `value` is text with a number in it: `18×`, `1,240`, `€ 4.50`, `0:12`. The number counts up from zero, or from `from`. Written as `"2:15 → 0:12"`, the first half is shown struck through and the figure runs from it to the second |

**`bullets`** — rows that come in one by one.

| Field | Meaning |
| --- | --- |
| `bullets` | a list of lines, or of `{ text, note, icon }`. `icon` is one of `check`, `cross`, `plus`, `minus`, `arrow`, `bolt`, `clock`, `search`, `star`, `lock`, `user`, `doc`, `spark`, `eye`; without one the row is numbered |

With as many beats as bullets, each row arrives as its line is spoken and the earlier rows
step back.

**`quote`**

| Field | Meaning |
| --- | --- |
| `quote` | the words |
| `by`, `role` | who said them, and who that is |

**`compare`** — two panels side by side.

| Field | Meaning |
| --- | --- |
| `before`, `after` | each `{ label, value, title, items }`, or just a line of text. `label` defaults to "Before" and "After"; `value` is a large figure, and the one in `after` runs from the one in `before`; `items` is a short list |

With two beats, each panel arrives with its line.

## A beat

One narrated sentence, and what happens while it is spoken.

| Field | Default | Meaning |
| --- | --- | --- |
| `say` | `""` | one sentence. This is what gets recorded as audio. |
| `do` | `[]` | see [actions.md](actions.md). Also accepted as `actions`. |
| `hold` | `0` | extra milliseconds of stillness after the actions, before the next beat |
| `id` | `<sceneId>.<n>` | |

A beat lasts as long as the longer of its narration and its actions, plus
`pacing.beatPadMs`. Narration is never cut off, and actions are never rushed to fit it.

**Beat ids are positional.** `filter.3` is the third beat of `filter`, and inserting a
beat above it makes every clip after that point belong to the wrong line. Once anybody
has recorded narration, adding or removing a beat means re-recording from that point
down. `vo:check` will tell you; it is not a warning to skip past.

## Writing a script that works

- One idea per beat, one sentence per beat. If a line needs a comma-and-then, it is two beats.
- Say what the viewer is about to see, then show it. Not the other way round.
- Under about twelve minutes total. Past that nobody finishes it.
- Never narrate the mechanics. "Klik op Filter" is not narration, it is a caption for
  something they can already see.
- Write for a technical viewer: name what changed and what it unblocks, without explaining
  basic UI or selling it. Context for an unfamiliar feature is one line, not a tutorial.
- Highlight the thing you are talking about. An unhighlighted grid is a wall of text.
