# Commands

Every command works on one demo. With a single demo present it is picked automatically;
otherwise pass `--demo <id>` or set `"demo"` in `config.local.json`.

| Command | What |
| --- | --- |
| `demo:new <id>` | scaffold `demos/<id>/` |
| `demo:list` | which demos this repo holds |
| `doctor` | check ffmpeg, the session, the host, the voice provider, the clips |
| `auth` | open the app, let a human log in, store the session |
| `probe` | alt-click any element to get a copy-pasteable selector |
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

## Flags

| Flag | Applies to | What |
| --- | --- | --- |
| `--demo <id>` | all | which demo |
| `--script <file>` | all | a script other than the demo's `scenes.yaml` |
| `--scenes a,b` | `record`, `render`, `vo:record` | limit to these scenes |
| `--host <url>` | all | override `target.baseUrl` |
| `--env <code>` | all | override `target.environment` |
| `--voice <provider>` | all | `elevenlabs`, `openai`, `azure`, `say`, `manual` |
| `--capture screen\|playwright` | `record` | capture backend |
| `--headed` | `record`, `auth`, `probe` | run the browser visibly |
| `--dry-run` | `record` | walk the script at real speed, capture nothing |
| `--fail-on-warn` | `record --dry-run` | exit non-zero unless the run is clean |
| `--strict` | `record` | a failed action stops the run instead of warning |
| `--allow-tts-gaps` | `record`, `voice` | fill missing hand-recorded clips with synthetic speech |
| `--force` | `voice`, `vo:record` | redo work that is already done |
| `--from <beat-id>` | `vo:record` | resume from a line |
| `--device <name>` | `vo:record` | audio input; `--device ""` lists them |
| `--no-futurize` | `record` | `afas` adapter only |

`--headed` is needed for anything that measures or captures the window, which includes a
dry run: the crop is derived from a real on-screen window. Headless is fine only for
checking that a script parses.

## The loop that matters

```sh
pnpm run record --demo <id> --dry-run --headed --fail-on-warn
```

Walks the script for real, captures nothing, and writes `demos/<id>/out/dryrun.json`:
every action, in order, with its status and why it failed. The exit code is the verdict.

Narrow it while you work, widen it before you believe it:

```sh
pnpm run record --demo <id> --dry-run --headed --fail-on-warn --scenes intro
```
