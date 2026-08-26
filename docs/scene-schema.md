# The scene file

`demos/<id>/scenes.yaml` is the script. Everything the video does comes from here.

```yaml
title: Weergaven in Profit Web
subtitle: Opgeleverd, juli 2026

scenes:
  - id: filter
    title: Filteren
    items: [124, 131]
    setup:
      - goto: view
      - waitFor: { role: table }
    beats:
      - say: Je filtert direct op de kolom zelf.
        do:
          - click: { role: button, name: Filter }
          - highlight: { target: ".filter-panel", label: "Filterpaneel" }
        hold: 600
    teardown:
      - click: { target: "Sluiten", optional: true, timeout: 1500 }
```

## Top level

| Field | Meaning |
| --- | --- |
| `title` | shown on every scene card |
| `subtitle` | the default second line on a card |
| `scenes` | in order; this is the order of the final cut |

## A scene

One chapter: one title card, one topic. It records to its own video segment, which is
why you can re-record a single scene with `--scenes filter` without touching the rest.

| Field | Default | Meaning |
| --- | --- | --- |
| `id` | `scene-N` | used for `--scenes`, segment filenames and beat ids. Renaming it re-points every voice clip in the scene. |
| `title` | the id | the card and the chapter chip |
| `card` | `true` | `false` skips the title card |
| `cardSubtitle` | the script's `subtitle` | |
| `items` | `[]` | GitHub project item numbers this scene demonstrates, for `coverage` |
| `setup` | `[]` | runs before recording starts, so it is never on camera |
| `beats` | `[]` | |
| `teardown` | `[]` | runs after recording stops. Put anything that undoes a change here, so the next run starts from the same state. |

Setup should leave the app exactly where the first beat expects it. If a scene only
works when the one before it ran first, it is not a scene, it is half of one.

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
- Highlight the thing you are talking about. An unhighlighted grid is a wall of text.
