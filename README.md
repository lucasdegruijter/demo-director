# demo-director

**Write a demo as a script. Let a coding agent shoot it. Read the narration yourself.**

Playwright drives your real application, ffmpeg records the browser, and one audio clip per spoken
line is laid underneath. Out comes a 1080p MP4 with the browser set in a window on a moving
background, a camera that zooms in on what is happening, animated title cards, transitions,
subtitles and chapter markers — no editing, and a restyle is a re-render, never a re-record.

When the UI changes you fix a selector and re-run one scene, instead of re-recording an afternoon.

![A scene title card, then the browser being driven: a highlight ring on the search box, text typed in, and a labelled card pointing at the suggestions](docs/media/demo.gif)

*Fourteen seconds of the `wikipedia` demo in this repo. Nothing here was edited by hand — the title
card, the ring, the callout and the subtitles are all produced from the script. You can
[run it yourself](#a-complete-demo-to-copy-from) in about three minutes.*

---

## The idea

A demo is three things: what to show, what to say, and who says it. This tool takes the first two
off your plate.

```
1. You tell an agent what shipped        "the new checkout flow, for the sales team"
2. It agrees the scope with you          six scenes, ~6 minutes, refunds left out
3. It builds the whole thing             drives your app, verifies every selector,
                                         writes the script, proves it runs clean
4. You read the narration aloud          one sentence at a time, ~15 minutes
5. It records and cuts the video         one command
```

Step 4 is the only part that needs you, because a human voice is the one thing worth not
automating.

## Start here

Hand your coding agent [**AGENTS.md**](AGENTS.md) and a list of features. That file is the whole
workflow contract: interview, confirm scope in writing, draft every scene in parallel and show you
a storyboard, then polish and hand back a script whose only missing piece is your voice.

```
Read AGENTS.md and build me a demo of <features>.
```

It will come back with a scene breakdown and wait for you to say yes before writing anything, and
again with a storyboard — one frame per narrated line — before it polishes.

Prefer to drive it yourself? Skip to [Doing it by hand](#doing-it-by-hand).

## What a demo looks like

Plain YAML. A **scene** is a chapter; a **beat** is one spoken sentence and what happens while it is
spoken.

```yaml
# demos/checkout/scenes/cart.yaml
title: The cart
setup: # off camera, before the take starts
  - goto: /shop
  - waitFor: { role: heading, name: Products }
beats:
  - say: Adding something to the cart no longer reloads the page.
    do:
      - click: { role: button, name: Add to cart }
      - highlight: { target: ".cart-count", label: "Now 1 item" }

  - say: And you can change the quantity without leaving the page.
    do:
      - click: { label: Quantity }
      - type: { text: "3" }
      - press: Enter
```

Each scene is a file, and `scenes.yaml` lists them in the order of the video. That is what lets an
agent hand every scene to a subagent and show you a storyboard of the whole demo within minutes.

A beat lasts as long as the **longer** of its narration and its actions, so picture and voice stay
in sync by construction. There are no hand-tuned waits, and swapping a synthetic voice for a human
one changes nothing about the timing.

## A complete demo to copy from

The clip above is not a mock-up. [`demos/wikipedia`](demos/wikipedia) is a finished demo against
the live site — four scenes, eighteen beats, real selectors — and it is the fastest way to see how
the pieces fit together:

| | |
| --- | --- |
| [scenes.yaml](demos/wikipedia/scenes.yaml) | the title and the order of the scenes |
| [scenes/](demos/wikipedia/scenes) | one file per scene: beats, setup, teardown |
| [demo.yaml](demos/wikipedia/demo.yaml) | what app, what URL, which adapter |
| [actions.mjs](demos/wikipedia/actions.mjs) | a custom verb, for something the tool couldn't express |
| [NOTES.md](demos/wikipedia/NOTES.md) | what the next person needs to know |

Because it runs against a public site, you can produce the video yourself on a fresh clone with no
credentials and no microphone:

```sh
pnpm run record --demo wikipedia --dry-run --headed   # watch it drive the browser, capture nothing
pnpm run demo --demo wikipedia --voice openai         # or record and cut the real thing
```

The second one needs an `OPENAI_API_KEY` in `.env` for a synthetic voice, and writes a 1080p MP4
with chapters and subtitles to `demos/wikipedia/out/`. That is exactly how the clip above was made.

`demos/wikipedia/actions.mjs` is worth a look even if you never run the demo: it is a handful of
lines that add a `waitForArticle` verb the tool doesn't ship, which is the intended answer to
"[the tool is missing something](#when-the-tool-is-missing-something)".

## Requirements

| | |
| --- | --- |
| Node 20+ and pnpm | |
| `ffmpeg` and `ffprobe` | on the `PATH` |
| Chromium | `npx playwright install chromium` |
| A microphone | only if you want a human voice-over |

Screen capture works on **Windows** (gdigrab) and **macOS** (avfoundation).

On macOS, grant Screen Recording permission to the app hosting your shell — VS Code, Terminal or
iTerm, *not* ffmpeg — and relaunch it. Without it ffmpeg silently records a black frame. Find the
app to allow with `ps -o comm= -p $(ps -o ppid= -p $PPID)`.

## Setup

```sh
pnpm install
npx playwright install chromium
cp config.local.example.json config.local.json   # Windows: copy config.local.example.json config.local.json
pnpm run doctor
```

`doctor` tells you what is missing. `.env` is only needed for a synthetic voice; a hand-recorded
one needs no API key at all.

To check the whole thing works before pointing it at your own app, the example config is set up to
run the `wikipedia` demo against the live site:

```sh
pnpm run record --dry-run --headed
```

A browser opens and walks a four-scene script at real speed without capturing anything. That is
also the loop you'll live in while writing a demo of your own.

## Demos live in folders

Each one owns its script, its config, its narration and its output, so two demos never collide and
a demo is worth handing to somebody else on its own.

```
demos/<id>/
  demo.yaml      what app, what URL, what it is called
  scenes.yaml    the script: title, and the scenes in order
  scenes/        one file per scene
  actions.mjs    optional: verbs this demo needs and the tool doesn't have
  voice/         narration, one clip per beat        (not tracked; the manifest is)
  out/           segments, timeline, the final video (not tracked)
  NOTES.md       whatever the next person needs to know
```

```sh
pnpm run demo:new checkout-flow
pnpm run scene:new cart --demo checkout-flow
pnpm run demo:list
```

Every command works on one demo. With a single demo present it is picked automatically; otherwise
pass `--demo <id>` or set `"demo"` in `config.local.json`. This repo ships two: `wikipedia`, a
worked example against a public site that runs on a fresh clone, and `smoke`, a two-beat sanity
check.

## Configuration

Four layers, later wins:

| Layer | Holds | Tracked |
| --- | --- | --- |
| `config.json` | tool defaults: pacing, theme, capture, output | yes |
| `demos/<id>/demo.yaml` | what makes this demo this demo | yes |
| `config.local.json` | your machine: your server, your microphone | no |
| command-line flags | this run only | — |

In `config.local.json`, top-level keys apply to every demo and keys under `demos.<id>` apply to
that one. Your microphone belongs at the top; a host belongs under `demos.<id>`. Keeping hosts out
of `demo.yaml` is what lets a colleague run your demo against their own environment.

Secrets go in `.env`, never in any of the above.

## Doing it by hand

```sh
pnpm run auth                      # log in once; the session is stored in state/
pnpm run record                    # drive the app + capture
pnpm run render                    # stitch the final cut
pnpm run demo                      # record + render in one go
```

### The fast loop

Getting the selectors right is the slow part, so do it without recording anything:

```sh
pnpm run record --dry-run --headed --fail-on-warn
pnpm run probe                     # alt-click any element for a copy-pasteable selector
```

A dry run walks the script at real speed (or in seconds with `--fast`), captures nothing, and writes
`demos/<id>/out/dryrun.json` — every action it attempted, in order, with its status and why it
failed. `--fail-on-warn` turns that into an exit code, which is what makes the loop something an
agent can run unattended until the script is clean.

### Re-shooting

`out/timeline.json` remembers what was recorded when, so one scene can be redone on its own:

```sh
pnpm run record --scenes cart,payment
pnpm run render
```

During a real take a selector that does not match is skipped with a warning and the camera holds,
so a first take always completes. `--strict` makes it a hard failure instead.

### What you get

| File in `demos/<id>/out/` | What |
| --- | --- |
| `<finalName>.mp4` | the final video, 1080p, with chapters. Its look comes from the theme: [docs/style.md](docs/style.md) |
| `captions.srt` | subtitles, from the same narration |
| `chapters.md` | chapter list with the issue numbers covered |
| `segments/<scene>.mp4` | per-scene raw takes |
| `timeline.json` | what was recorded when |
| `dryrun.json` | the last dry run's verdict (`dryrun.<scenes>.json` for a `--scenes` run) |
| `storyboard.html` | one frame per beat with its narration, from `pnpm run storyboard` |

## The voice-over

### In your own voice

A human voice carries a delivery demo better than any TTS. Set `voice.provider` to `manual`:

```sh
pnpm run vo:sheet                  # the read-aloud sheet
pnpm run vo:record                 # record it line by line
pnpm run vo:check                  # what is missing or out of date
```

`vo:record` shows one line at a time. `Enter` starts and stops the take, plays it back, and asks
whether to keep it, redo it or skip it. Takes are trimmed, loudness-matched to −16 LUFS and
downmixed to mono on the way in, so a session recorded over several sittings still sounds like one.

Beat ids are positional, so inserting a beat mid-scene would silently re-point every later clip.
`vo:check` reports that as drift and `record` refuses to start until it is resolved.

Takes are not tracked in git; only `voice/manifest.json` is, so drift can be detected on a machine
that does not have the clips.

### Synthetic

```sh
pnpm run voice                     # cached by content hash; re-runs are free
```

Set `voice.provider` to `elevenlabs`, `openai` or `azure` and put the key in `.env`. Good enough
for reviewing timing; use a real voice for anything you'll show a customer. `--allow-tts-gaps`
fills only the lines you haven't recorded yet, which is handy for a draft.

## When the tool is missing something

The built-in verbs are what earlier demos happened to need, not a fixed vocabulary. A demo that
needs more should add it rather than work around it:

1. a verb in `demos/<id>/actions.mjs` — loaded automatically, no registration
2. an adapter at `demos/<id>/adapter.mjs` — when the whole app behaves differently
3. a change to `src/` — when another app would want it too

Custom verbs behave exactly like built-ins: they appear in the run report, honour `optional`, and
fail the run when they throw. See [docs/extending.md](docs/extending.md).

## Documentation

| | |
| --- | --- |
| [AGENTS.md](AGENTS.md) | the workflow contract for a coding agent |
| [docs/scene-schema.md](docs/scene-schema.md) | every field of a scene and a beat |
| [docs/style.md](docs/style.md) | themes, the camera, cards, transitions, music |
| [docs/actions.md](docs/actions.md) | every action, every option |
| [docs/commands.md](docs/commands.md) | every command and flag |
| [docs/extending.md](docs/extending.md) | adding verbs the tool doesn't have |
| [docs/parallel.md](docs/parallel.md) | writing scenes in parallel: who owns what, what may overlap |
| [docs/adapters.md](docs/adapters.md) | driving an app that needs more than plain navigation |
| [docs/troubleshooting.md](docs/troubleshooting.md) | the failures that have already cost time |
| [docs/conventions.md](docs/conventions.md) | house style |

## Keeping a demo honest

If the demo covers a delivery, check it against the board it delivers:

```sh
pnpm run board      # cache the Done column of the configured GitHub project
pnpm run coverage   # list Done items that no scene demonstrates
```

## License

MIT — see [LICENSE](LICENSE).
