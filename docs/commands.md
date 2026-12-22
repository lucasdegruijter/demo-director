# Commands

Every command works on one demo. With a single demo present it is picked automatically;
otherwise pass `--demo <id>` or set `"demo"` in `config.local.json`.

| Command | What |
| --- | --- |
| `demo:new <id>` | scaffold `demos/<id>/`; `--scenes a,b,c` adds a scene file for each |
| `scene:new <id>` | add `scenes/<id>.yaml` to a demo and list it in `scenes.yaml` |
| `demo:list` | which demos this repo holds |
| `doctor` | check ffmpeg, the session, the host, the voice provider, the clips |
| `auth` | open the app, let a human log in, store the session |
| `probe` | alt-click any element to get a copy-pasteable selector |
| `inspect` | list the elements on a screen with verified targets and match counts — see below |
| `browser` | keep a browser running for dry runs to reuse; `--headless` to hide it |
| `storyboard` | `record --dry-run --fast --storyboard`: one frame per beat, on one page |
| `list` | the scenes and beats of the script |
| `board` | cache the Done column of the demo's GitHub project |
| `coverage` | which board items no scene demonstrates |
| `voice` | synthesize the narration |
| `vo:sheet` | write the read-aloud sheet |
| `vo:record` | record the narration by hand, one clip per beat |
| `vo:check` | which clips are missing or out of date |
| `record` | drive the app and capture video |
| `render` | mux the narration and stitch the final cut |
| `all` (`pnpm run demo`) | record + render |
| `draft` | a quick preview video before anyone records narration — see below |

## Flags

| Flag | Applies to | What |
| --- | --- | --- |
| `--demo <id>` | all | which demo |
| `--script <file>` | all | a script other than the demo's `scenes.yaml` |
| `--title <text>` | `demo:new`, `scene:new` | instead of a title made from the id |
| `--intent <text>` | `scene:new` | one line on what the scene is for, written into the file |
| `--goto <where>` | `scene:new` | where the scene's `setup` starts; `start` without it |
| `--after <scene>` | `scene:new` | list the new scene after this one instead of last |
| `--scenes a,b` | `record`, `render`, `all`, `draft`, `vo:record` | limit to these scenes |
| `--host <url>` | all | override `target.baseUrl` |
| `--env <code>` | all | override `target.environment` |
| `--voice <provider>` | all | `elevenlabs`, `openai`, `azure`, `say`, `manual` |
| `--capture screen\|playwright` | `record` | capture backend: the display, or the page itself (headless, no permission needed) |
| `--dry-run` | `record` | walk the script at real speed, capture nothing |
| `--fast` | `record` | a dry run with no pacing and no voice; implies `--dry-run` |
| `--storyboard` | `record` | a dry run that also writes `out/storyboard.html`; implies `--dry-run` |
| `--headed` | `record --dry-run`, `record --capture playwright`, `all`, `draft`, `inspect` | show the browser; these are headless without it |
| `--report <name>` | `record --dry-run` | write the report to `out/dryrun.<name>.json` |
| `--fail-on-warn` | `record --dry-run` | exit non-zero unless the run is clean |
| `--headless` | `browser` | keep the warm browser off screen |
| `--strict` | `record`, `all`, `draft` | a failed action stops the run instead of warning |
| `--allow-tts-gaps` | `record`, `voice` | fill missing hand-recorded clips with synthetic speech |
| `--force` | `voice`, `vo:record` | redo work that is already done |
| `--from <beat-id>` | `vo:record` | resume from a line |
| `--device <name>` | `vo:record` | audio input, else `voice.manual.inputDevice`; `--device ""` lists them. A silent take is flagged. |
| `--no-futurize` | `record` | `afas` adapter only |

A dry run is headless unless you pass `--headed`, and needs neither ffmpeg nor screen
recording permission. A real recording of the screen is always headed, as are `auth` and
`probe`; `--capture playwright` records headless unless you pass `--headed`.

## Mapping a screen

`inspect` is how a selector gets verified without a human: one call opens the app, optionally
walks to a state, and lists what is on screen. It reuses the browser `pnpm run browser` keeps
warm when there is one.

```sh
pnpm run inspect --demo <id>
pnpm run inspect --demo <id> --url view --scope "#toolbar" --screenshot
pnpm run inspect --demo <id> \
  --do '[{ click: { role: button, name: Filter } }, { type: { text: "Jansen" } }]' \
  --check '{ role: option, name: Jansen }' --check ".menu-item"
```

| Flag | What |
| --- | --- |
| `--url <path\|url\|start\|view>` | where to go first, as `goto` takes it. Default `start` |
| `--do '<actions>'` | a YAML or JSON list of actions to run first, in the syntax of `scenes.yaml`. They run without pacing; a failed one is reported and makes the exit code 1 |
| `--scope <target>` | only what is inside this element |
| `--find <text>` | only elements whose name, text, test id or id contains this |
| `--all` | the whole page instead of the viewport |
| `--limit <n>` | how many elements to list. Default 150 |
| `--check '<target>'` | repeatable. Match count, visibility and box of one target, written as a string or as `{ role: button, name: Save }` |
| `--screenshot` | save a PNG to `demos/<id>/out/inspect/` with each listed element numbered as in the listing |
| `--json` | machine-readable output |
| `--headed` | show the browser. Headless otherwise |

Each element gets two lines: what it is and where, then the target to paste into a script and a
plain CSS selector for `highlight`.

```
[7] button "Search" @671,17 71x32
     { role: button, name: "Search" }   |   css "#searchform button.cdx-button"
```

Everything printed has been resolved the way the tool resolves it. Read the `!!` notes: a target
with more than one match resolves to the first, and the note says whether that first one is the
element listed. `(positional)` marks a target that only works by counting, `(covered)` an
element with something drawn over it. The demo's own overlay is left out of every count.

Elements inside iframes are not listed.

## The loop that matters

```sh
pnpm run record --demo <id> --fast --fail-on-warn --scenes intro
```

Walks the scene for real, captures nothing, and writes a report: every action, in order,
with its status and why it failed. The exit code is the verdict.
A scene without beats, and a beat with neither `say` nor `do`, count as warnings: they
would record nothing.

`--fast` keeps every action and drops everything that only exists for the viewer: title
cards, waiting out the narration, holds, the cursor glide, typing delay. Fixed `wait`
actions are cut to 50 ms; `waitFor` still waits for real. No voice is generated, so no API
key is needed. It answers "do the selectors match and does the flow hold" in seconds.

It does not answer "does this work at the speed of the recording". An app can behave
differently when given time between actions, so finish with one run at real speed:

```sh
pnpm run record --demo <id> --dry-run --fail-on-warn
```

## Draft

```sh
pnpm run draft --demo <id>
```

Records the whole script headless with the page capture (`--capture playwright`, whatever
the config says) and renders it at 1280x720 with a fast encoder setting, to
`out/<id>.draft.mp4`. It takes about as long as the script runs, plus half a minute.

The voice is the configured provider. With `manual`, lines that have a clip use it and the
rest are spoken by `voice.manual.fallbackProvider`; a provider whose API key is missing
falls back to `say` on macOS. `--voice say` forces that.

A draft never touches the real recording: its takes, timeline and cache live in
`out/draft/`. With `--scenes a,b` only those scenes are taken again, and the video is cut
from every scene drafted so far.

## Storyboard

```sh
pnpm run storyboard --demo <id>
```

Takes a screenshot at the end of every beat, highlights still showing, into
`out/storyboard/<beat-id>.png`, and writes `out/storyboard.html`: every scene, and per beat
the frame, the narration and any warning from the run. Open it in a browser. It is the
quickest way for a person to review a draft, and the place to catch an action that
reported `ok` and did the wrong thing.

The page is rebuilt from the whole script, every frame on disk and every report in `out/`,
so scene-limited runs each fill in their own part. A beat nobody has walked yet shows as
"no frame yet". Per scene the newest report wins.

## Several runs at once

A full dry run writes `out/dryrun.json`. A run limited with `--scenes a,b` writes
`out/dryrun.a+b.json` instead, and `--report <name>` picks the name yourself, so runs of
different scenes of one demo can go on side by side without overwriting each other's
verdict. Frames are keyed by beat id. Do this with `--fast`: a real-speed run prepares the
voice track, and that cache is shared.

Two runs of the *same* scene at once still collide, in the app if nowhere else.
[parallel.md](parallel.md) has the rest: sessions, shared data, who edits which file.

## A warm browser

```sh
pnpm run browser --demo <id> --headless
```

Launches one browser and keeps it until Ctrl+C. While it runs, every dry run of that demo
connects to it instead of launching its own, opens a fresh context from the stored session,
and closes only that context. Worth it when the app is slow to start; for a light page the
launch is not what you are waiting for.

The browser decides whether you see anything: against a warm browser `--headed` on the dry
run has no effect. Real recordings never use it. Its address is in
`state/browser.<id>.json`, removed when the browser stops; a stale file is noticed and
ignored.
