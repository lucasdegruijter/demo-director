# Troubleshooting

## Silent no-ops are the main failure mode

An action can succeed and still not do what you meant. No warning does not mean it worked.

Read `demos/<id>/out/dryrun.json` after a dry run and look at the frames in
`out/storyboard.html` (`pnpm run storyboard`). After a real take, look at actual frames:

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
`${`, no stray backslashes. Get it wrong and the injection fails quietly: no cursor, no
highlights, no key badges, and the recording otherwise looks fine.

## Two ways to capture

`--capture screen` (the default) films the browser window on the display. It is the sharpest,
and it needs a display, a visible window and, on macOS, Screen Recording permission.

`--capture playwright` records the page through the browser's own screencast. It runs
headless, needs no permission and no display, and is what CI, drafts and agents should use.
It captures at two video pixels per CSS pixel, by telling the headless browser its screen is
that dense; the page sees `devicePixelRatio` 2 and the same CSS pixels. Set
`capture.screencastScale` to `1` for smaller files and a faster encode. Add `--headed` to
watch it; a headed run records at whatever your display gives.

Both write the same timeline. `captureScale` in it says which one made a segment.

## Events are off from the picture

Every `t` in the timeline counts from the first frame of the segment. The screencast stamps
its frames, so there is nothing to line up. A screen capture starts some unknown time after
ffmpeg is launched, so the page flashes magenta once, the flash is found in the file and the
head is cut off just after it. Each scene reports how it went:

```
⏱  marker sync, 1240ms cut from the head, off by at most ~12ms
```

`duration sync` instead means the flash was not found, and the offset was estimated from
the length of the file. That is good to a few frames at best, and it nearly always means the
capture is not showing the browser at all: see the next section.

## Screen capture

`src/capture.mjs` picks a backend from `process.platform`:

- **macOS** — `avfoundation`, cropped with the `crop` filter
- **Windows** — `gdigrab`, which crops at the source, so no filter is added

The crop is `window.screenX/screenY` plus the viewport, taken relative to the screen being
captured and multiplied by a **measured** scale factor: the width of one grabbed frame of that
screen over its width in points. That is deliberately not `devicePixelRatio`, which diverges
from it under display scaling and would shift the crop.

With more than one display on macOS, ffmpeg's `Capture screen 0`, `1`, … are matched to the
displays by the size and shape of a frame from each. `capture.display` picks one:

- `"auto"` (the default) captures whichever screen the browser window is on
- a number captures that `Capture screen N`, and moves the browser window onto it first

At the start of a take you get the screen it settled on:

```
screen 1 "Built-in Retina Display" 1728x1117 pt at 192,1440 → 3456x2234 px (scale 2.000)
```

If that line names the wrong screen the crop is wrong; set `capture.display` to the right
number. A page that is not on the captured screen stops the take with `The page … is not on
the captured screen`, rather than recording a sliver of it. On Windows the whole desktop is one
screen and the browser must be on the primary display.

Before the first take the page flashes once and one frame is grabbed to check the flash is in
it. `The browser window does not show in the capture` means it was not: another window covers
the browser, or, on macOS, Screen Recording permission is missing. That permission belongs to
the app hosting your shell — VS Code, Terminal, iTerm — not to ffmpeg, and without it ffmpeg
records the desktop without its windows, or black, and says nothing.

A dry run does none of this. It never calls ffmpeg, so it works without the permission and
without a screen. So does `--capture playwright`, which records without looking at the screen.

## The viewport is not the configured size

Final videos with black bars mean the page was not exactly `browser.viewport`. The window is
opened at a guess and then resized until `window.innerWidth/innerHeight` match, because the
height of the browser's own toolbar varies. If that fails you get:

```
viewport is 1600x842, not the configured 1600x900 — the screen may be too small for it.
```

Use a smaller viewport or a bigger display. With `browser.maximize` on, the viewport is
whatever the screen leaves and no correction is made.

## A fast run passes and the real-speed run does not

`--fast` removes every pause, so it can click through something the app only shows after an
animation, or miss a tooltip that needs a hover to settle. It can also fail where real speed
passes, when an action relied on the narration to give the app time. Either way the fix is
a `waitFor` on the thing the next action needs, not a longer `wait`.

## A dry run uses a browser you forgot about

If `state/browser.<id>.json` exists and its browser answers, dry runs connect to it. Stop
`pnpm run browser` to go back to a browser per run.

## The mouse pointer

`parkRealPointer()` puts the real cursor in the bottom-right corner before each scene, otherwise a
tooltip from wherever the mouse happened to sit stays pinned on screen for the whole take. A dry
run leaves the real pointer alone. macOS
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

The exception is a timeline from before version 2, whose takes have the cards and captions
burned in. Recording any scene into one drops the old takes (they stay in
`out/timeline.v1.json`), so record every scene again.

## The `say` provider does not exist off macOS

`resolveProvider` throws a clear error rather than silently falling back when no API key is set.
