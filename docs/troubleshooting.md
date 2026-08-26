# Troubleshooting

## Silent no-ops are the main failure mode

An action can succeed and still not do what you meant. No warning does not mean it worked.

Read `demos/<id>/out/dryrun.json` after a dry run, and look at actual frames after a real take:

```sh
ffmpeg -ss 12 -i demos/<id>/out/segments/<scene>.mp4 -frames:v 1 frame.png
```

If a beat's job was to open a panel, look at the frame and see the panel.

## `highlight` takes plain CSS only

It resolves through `querySelectorAll` inside the page, so Playwright's `>>` chaining does not
exist there. Use `:nth-child(n)` and friends. Every other action goes through Playwright and may
use the full syntax.

`highlight` does walk shadow roots, so a descendant selector crossing a shadow boundary
(`afas-table thead`) works even though a plain `querySelector` could never match it.

## The overlay breaks silently

`src/overlay.mjs` is a nested template literal. No `//` comments in its CSS, no backticks, no
`${`, no stray backslashes. Get it wrong and the injection fails quietly: no title cards, no
subtitles, and the recording otherwise looks fine.

## Screen capture

`src/capture.mjs` picks a backend from `process.platform`:

- **macOS** — `avfoundation`, cropped with the `crop` filter
- **Windows** — `gdigrab`, which crops at the source, so no filter is added

The crop comes from `viewportRect(page)`: `window.screenX/screenY` plus the viewport, multiplied by
a **measured** scale factor. The scale is found by grabbing one frame of the whole desktop and
comparing its width to `window.screen.width` — deliberately not `devicePixelRatio`, which diverges
from it under Windows display scaling and would shift the crop.

At the start of a run you get:

```
screen 1920x1080 pt → 2400x1350 px (scale 1.250)
```

If that line is wrong the crop is wrong. Check the display scaling, and check the browser window is
on the primary display.

**Known rough edge:** offsets are clamped to a minimum of 2, so a window on a display to the *left*
of the primary one has negative offsets and crops wrong. Keep the browser on the primary display.

On macOS, Screen Recording permission belongs to the app hosting your shell — VS Code, Terminal,
iTerm — not to ffmpeg. Without it ffmpeg records black and says nothing.

## The mouse pointer

`parkRealPointer()` puts the real cursor in the bottom-right corner before each scene, otherwise a
tooltip from wherever the mouse happened to sit stays pinned on screen for the whole take. macOS
uses `osascript`, Windows uses `System.Windows.Forms.Cursor::Position`. If it fails it fails
quietly and the recording continues.

## Modifier keys differ by platform

Ctrl-click on macOS is a right-click; use `modifiers: ["Meta"]` there. On Windows `Control` is
Control. A scene written on one platform usually needs this changed on the other.

## Playwright routes: the last one registered wins

Relevant to any adapter that intercepts requests.

## Voice-over drift

Beat ids are positional. `src/scenes.mjs` names an unlabelled beat `<scene>.<n>`, so inserting a
beat shifts every later id and re-points every later clip.

- `record` refuses to start when a recorded line no longer matches the script (`guardDrift()`)
- `vo:check` shows exactly which lines changed
- `pnpm run vo:record --force --scenes <id>` re-records them

Give a beat an explicit `id` if you expect to insert around it.

## Recovering a partial run

You do not need to re-record everything. `out/timeline.json` keeps each scene's take, so
`pnpm run record --scenes <id>` followed by `pnpm run render` replaces just that one.

## The `say` provider does not exist off macOS

`resolveProvider` throws a clear error rather than silently falling back when no API key is set.
