# Building a demo in parallel

Writing a scene is mostly waiting: map a screen, try a selector, run, read the report.
Scenes are independent by design — each one's `setup` brings the app to where it starts —
so several can be written at the same time. [AGENTS.md](../AGENTS.md) has the workflow and
the brief for a worker; this page is why it holds, and where it stops holding.

## Who owns what

| File | Owner |
| --- | --- |
| `demos/<id>/demo.yaml`, `NOTES.md` | the lead |
| `demos/<id>/scenes.yaml` — title, subtitle, the order of the scenes | the lead |
| `demos/<id>/scenes/<scene>.yaml` | the one worker writing that scene |
| `demos/<id>/actions.mjs` — verbs more than one scene uses | the lead, before the fan-out |
| `demos/<id>/actions/<scene>.mjs` — verbs one scene needs | that scene's worker |
| `src/`, `docs/`, `config.json` | the lead, never during a fan-out |

Nobody edits a file somebody else owns, so nothing has to be merged.

Every `.mjs` file in `demos/<id>/actions/` is loaded next to `actions.mjs`. A verb defined
in two files stops every run with an error naming both, so name a verb after what it does
in that scene rather than `prepare` or `open`. A file that does not parse stops every run
of the demo too, with the file named; whoever does not own it should run again in a moment.

A worker that needs a change to a shared verb, an adapter or the tool itself reports it
instead of making it.

## What may run at the same time

| | |
| --- | --- |
| fast dry runs of different scenes | yes — each writes `out/dryrun.<scene>.json` and frames keyed by beat id |
| `inspect` | yes |
| two runs of the same scene | no — same report file, same frames, same state in the app |
| scenes that change the same data | no — mark them `serial: true` and give them to one worker |
| a real-speed dry run, `voice`, `vo:*`, `draft` | no — the voice cache is shared |
| a real recording | no — it captures the screen |
| `auth` | the lead, once, before anything else runs |

`pnpm run storyboard` rebuilds `out/storyboard.html` from the whole script, every frame on
disk and the newest report per scene, so workers running it for their own scene each fill
in their part of the same page.

## Sessions

Every run opens its own browser context from the session `pnpm run auth` stored. Most apps
accept any number of those. Some keep one session per account and sign the older one out
when another connects, and then two workers log each other out for as long as they run.

It cannot be told from the outside, so the lead tries it once before the fan-out: two fast
dry runs of two different scenes at the same time. If either ends logged out, run the
workers one after another. Fewer is not safer; with one session per account, two is
already too many.

## Shared data

A scene that only looks is safe next to anything. A scene that creates, edits or deletes a
record is safe only next to scenes that do not read that record. The lead decides this
from the scope, writes `serial: true` in the stub, says in the brief which records the
scene may touch, and hands all serial scenes to a single worker. The tool does not enforce
`serial`; it is a note between agents.

`teardown` is what makes the second run of a scene start where the first did. A scene whose
changes cannot be undone needs data of its own, or the developer's word that it may be
left behind.

## A warm browser

`pnpm run browser --demo <id> --headless` keeps one browser running; dry runs and `inspect`
connect to it and open their own context. Worth it when the app is slow to start. It does
not change anything above: contexts are still separate, and sessions still collide if the
app says so.

## What parallel work does not prove

Each worker proved its scene alone. The lead's full `pnpm run storyboard` is the first run
of all scenes in order, and the real-speed dry run is the first with pacing. Both are
still needed.
