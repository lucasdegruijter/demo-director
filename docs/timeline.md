# The timeline

`demos/<id>/out/timeline.json` is the contract between `record` and `render`. The recorder
captures the app and writes down what happened when; the renderer draws everything else.

Since version 2 a segment holds **only what has to follow the live page**: the app, the
drawn cursor, click ripples and highlights. Title cards, captions, the chapter chip, the
frame around the browser, zooms, transitions, the progress bar and sound are all added at
render time. Restyling a demo is a re-render, never a re-record.

```jsonc
{
  "version": 2,
  "title": "Checkout, end to end",
  "subtitle": "Shipped, July 2026",
  "viewport": { "width": 1600, "height": 900 },   // CSS px of the recorded page
  "scenes": {
    "cart": {
      "title": "The cart",
      "items": ["124"],
      "file": "/abs/path/out/segments/cart.mp4",
      "recordedAt": "2026-12-10T12:00:00.000Z",
      "card": true,                 // false: the renderer shows no chapter card for it
      "cardSubtitle": null,
      "captureScale": 2,            // captured px per CSS px in `file`
      "beats": [
        { "id": "cart.1", "offsetMs": 0, "durationMs": 4200,
          "text": "Adding something no longer reloads the page.",
          "audio": "/abs/path/clip.mp3", "audioMs": 3100 }
      ],
      "events": [
        { "t": 850,  "type": "click",     "x": 640, "y": 380 },
        { "t": 1900, "type": "type",      "x": 400, "y": 120, "rect": { "x": 300, "y": 100, "w": 200, "h": 40 }, "text": "Coffee" },
        { "t": 2600, "type": "key",       "keys": "Enter" },
        { "t": 3000, "type": "highlight", "rect": { "x": 100, "y": 200, "w": 300, "h": 80 }, "label": "Now 1 item" },
        { "t": 4100, "type": "clearHighlight" },
        { "t": 5000, "type": "zoom",      "rect": { "x": 0, "y": 0, "w": 800, "h": 450 }, "scale": 1.8, "durationMs": 2500 },
        { "t": 7600, "type": "zoomOut" },
        { "t": 8000, "type": "scroll",    "by": 400 }
      ]
    }
  }
}
```

## Rules

- `offsetMs` and every event's `t` are milliseconds from the first frame of `file`.
- All coordinates are **CSS pixels of the page viewport**, origin top-left. `x`/`y` is a
  point of interest; `rect` is `{ x, y, w, h }`. Multiply by `captureScale` for video pixels.
- A segment starts at the scene's first beat. There is no card baked into it.
- `events` is ordered by `t`. A renderer must ignore event types it does not know.
- `zoom` is an explicit request from the script (`zoom:` action). The other events are what
  automatic zoom is derived from. `zoom` without `durationMs` holds until `zoomOut` or the
  end of the beat.
- A page scroll is logged as one `scroll` per burst, whatever caused it: the `scroll` action,
  a click that brought its target into view, the app itself. A highlight that moved with it
  is logged again with its new `rect` and `moved: true`; one that left the viewport is
  logged as `clearHighlight`.
- A timeline without `"version": 2` is a legacy take with the chrome burned in. The
  renderer stitches it as it always did and adds nothing. The first version 2 recording
  into such a timeline drops its scenes (the old file is kept as `timeline.v1.json`),
  because the two kinds cannot share a video.

## Optional fields

A recorder may add these; a renderer must not depend on them.

| Where | Field | Meaning |
| --- | --- | --- |
| scene | `url` | the page's URL at the first beat |
| scene | `sync` | how `t = 0` was tied to the file: `{ method, headMs, errorMs }`. `method` is `screencast` (frames are stamped, nothing to align), `marker` (a colour flash was found in the capture and cut off with the head; `errorMs` is how far its length in the file differs from its length on the clock) or `duration` (the flash was not found, so the head is estimated from the file's length) |
| `click` | `count: 2`, `button: "right"` | a double click, a right click |
| `type` | `durationMs` | how long the typing takes; `0` for a `fill` |
| `highlight` | `labelRect` | where the callout was drawn, `{ x, y, w, h }`. It goes wherever there is room, so it is not always above `rect` |
| `highlight` | `scrim: true` | the rest of the page is dimmed |
| `highlight` | `moved: true` | the same highlight at a new place after the page moved, not a new one |
| `scroll` | `byX`, `durationMs` | sideways distance; how long the burst lasted |
| `scroll` | `rect` | present when an element was scrolled rather than the page |
| — | `{ "type": "chapter", "text" }` | the script's `chapter:` action |
| — | `{ "type": "card", "title", "subtitle" }` | the script's `card:` action: a full-screen card from `t` until the next `hideCard`, or the end of the scene. `subtitle` may be absent. Every other field of the action is passed through as written: `kind` (`stat`, `bullets`, `quote`, `compare`) and that kind's fields, see [scene-schema.md](scene-schema.md#information-cards) |
| — | `{ "type": "hideCard" }` | the script's `hideCard` action |
