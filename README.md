# demo-director

Turn a product demo into a script, and let the machine shoot it.

Playwright drives the real application, ffmpeg records the browser viewport, and one audio clip per
spoken line is laid underneath. The result is a single 1080p MP4 with chapter markers and subtitles.
Re-shooting after a UI change is one command, and a single scene can be redone without touching the
rest of the video.

The intended way to use it is to hand [AGENTS.md](AGENTS.md) to a coding agent along with a list of
features. It interviews you, agrees the scope, drives your app to verify every selector, writes the
script, and proves it runs. You record the narration in your own voice and press go.

## Why not just screen-record it

Hand-recorded demos rot. A button moves, a label changes, the take is three months old, and
re-recording means another afternoon of clicking, missing a word, and starting over. Here the demo
is source code: fix the selector, run `pnpm run record --scenes acties`, render, done.

The recorder also draws its own title cards, chapter markers, highlight rings and subtitles into
the page before capturing, so there is no compositing step afterwards.

## How it works

```
demos/<id>/scenes.yaml   what to show + what to say   (normally the only file you edit)
        │
        ├── voice   → one audio clip per spoken line
        │             synthesized (ElevenLabs/OpenAI/Azure) or recorded by hand
        ├── record  → Playwright drives the app, ffmpeg captures one mp4 per scene;
        │             each beat waits for the real length of its narration clip
        └── render  → narration placed at each beat's recorded offset, scenes stitched
                      into one mp4 + chapters + captions.srt
```

Because a beat waits for the **actual duration** of its audio, picture and voice stay in sync by
construction. There are no hand-tuned `sleep`s to maintain, and swapping a synthetic voice for a
human one changes nothing about the timing model.

## Requirements

- Node 20+ and pnpm
- `ffmpeg` and `ffprobe` on the `PATH`
- Chromium via `npx playwright install chromium`

Screen capture works on **macOS** (avfoundation) and **Windows** (gdigrab). On macOS you must grant
Screen Recording permission to the application that hosts your shell — VS Code, Terminal or iTerm,
not ffmpeg itself — and relaunch it. Without it ffmpeg silently records a black frame. Check which
app to allow with `ps -o comm= -p $(ps -o ppid= -p $PPID)`.

## Setup

```sh
pnpm install
npx playwright install chromium
cp .env.example .env                        # only needed for a synthetic voice
cp config.local.example.json config.local.json
pnpm run doctor
```

## Demos

Every demo is a folder. It holds its own script, its own configuration, its own narration and its
own output, so two demos never collide and a demo is worth sharing on its own.

```
demos/<id>/
  demo.yaml      what app, what URL, what it is called
  scenes.yaml    the script
  voice/         narration, one clip per beat (not tracked; the manifest is)
  out/           segments, timeline, the final video (not tracked)
  NOTES.md       whatever the next person needs to know
```

```sh
pnpm run demo:new checkout-flow     # scaffold one
pnpm run demo:list                  # what this repo holds
```

Every command works on one demo. With a single demo present it is picked automatically; otherwise
pass `--demo <id>` or set `"demo"` in `config.local.json`.

## Configuration

Four layers, later wins:

| Layer | Holds | Tracked |
| --- | --- | --- |
| `config.json` | tool defaults: pacing, theme, capture, output | yes |
| `demos/<id>/demo.yaml` | what makes this demo this demo | yes |
| `config.local.json` | your machine: your server, your microphone | no |
| command-line flags | this run only | — |

In `config.local.json`, top-level keys apply to every demo and keys under `demos.<id>` apply to
that one. A host belongs under `demos.<id>`; a microphone belongs at the top. Keeping hosts out of
`demo.yaml` is what lets a colleague run your demo against their own environment.

Secrets go in `.env`, never in any of the above.

## Recording

```sh
pnpm run auth                      # log in once; the session is stored in state/
pnpm run record                    # drive the app + capture
pnpm run render                    # stitch the final cut
pnpm run demo                      # record + render in one go
```

Re-shoot a single scene; everything else is reused from the previous take, because
`out/timeline.json` remembers what was recorded when:

```sh
pnpm run record --scenes selectie,acties
pnpm run render
```

Calibrating a demo against a fresh environment is the slow part, so there is a fast loop for it:

```sh
pnpm run record --dry-run --headed --fail-on-warn   # real timing, real clicks, no ffmpeg
pnpm run probe                                      # alt-click any element for a selector
```

A dry run writes `demos/<id>/out/dryrun.json`: every action it attempted, in order, with its status
and, when something went wrong, why. `--fail-on-warn` turns that into an exit code, which is what
makes the loop something an agent can run unattended.

During a real take a selector that does not match is skipped with a warning and the camera holds,
so a first take always completes. `--strict` turns that into a hard failure instead.

Output lands in `demos/<id>/out/`:

| File | What |
| --- | --- |
| `<finalName>.mp4` | the final video, 1080p, with chapters |
| `captions.srt` | subtitles, from the same narration script |
| `chapters.md` | chapter list with the issue numbers covered |
| `segments/<scene>.mp4` | per-scene raw takes |
| `timeline.json` | what was recorded when |
| `dryrun.json` | the last dry run's verdict |

## The voice-over

### Synthetic

```sh
pnpm run voice                     # cached by content hash; re-runs are free
```

Set `voice.provider` to `elevenlabs`, `openai` or `azure` and put the key in `.env`. On macOS the
built-in `say` voice is the fallback — fine for reviewing timing, not for delivery.

### Recorded by hand

A human voice carries a delivery demo better than any TTS. Set `voice.provider` to `manual` and:

```sh
pnpm run vo:sheet                  # out/voiceover-script.md — the read-aloud sheet
pnpm run vo:record                 # record it line by line
pnpm run vo:check                  # what is missing or out of date
```

`vo:record` shows one line at a time, `Enter` starts and stops the take, plays it back and asks
whether to keep it, redo it or skip it. Each clip is written straight to `voice/<beat-id>.wav`, so
nothing has to be renamed. Takes are trimmed, loudness-matched to −16 LUFS and downmixed to mono on
the way in, which keeps a session recorded over several sittings sounding like one.

Beat ids are positional, so inserting a beat mid-scene would silently re-point every later clip.
`vo:check` reports that as drift and `record` refuses to start until it is resolved. Pass
`--allow-tts-gaps` to fill missing lines with synthetic speech for a draft.

Audio takes are not tracked in git; only `voice/manifest.json` is, so drift can be detected on a
machine that does not have the clips.

## Writing a demo

A **scene** is one screen or context. A **beat** is one spoken line plus the actions that happen
while it is spoken. The beat ends when both the line and the actions are done.

```yaml
- id: selectie
  title: Selecteren in de weergave
  items: ["7183", "9200"] # issues this scene demonstrates
  setup: # runs before the camera rolls
    - goto: view
    - waitFor: "afas-table"
  beats:
    - say: Selectie is volledig uitgewerkt.
      do:
        - click: "afas-table tbody tr"
        - highlight: { target: "afas-toolbar", label: "Rij-acties" }
        - wait: 900
```

- [docs/scene-schema.md](docs/scene-schema.md) — every field of a scene and a beat
- [docs/actions.md](docs/actions.md) — every action, every option
- [docs/commands.md](docs/commands.md) — every command and flag
- [docs/extending.md](docs/extending.md) — adding verbs the tool does not have
- [docs/adapters.md](docs/adapters.md) — driving an app that needs more than plain navigation
- [docs/troubleshooting.md](docs/troubleshooting.md) — the failures that have already cost time

## Keeping a demo honest

If the demo is meant to cover a delivery, it can be checked against the board it delivers:

```sh
pnpm run board      # cache the Done column of the configured GitHub project
pnpm run coverage   # list Done items that no scene demonstrates
```
