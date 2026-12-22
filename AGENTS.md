# AGENTS.md

You are making a screen demo. A developer tells you what to show; you produce a
recorded, scripted demo of it. They record the narration in their own voice at the end.
Everything before that is yours.

Read [docs/actions.md](docs/actions.md), [docs/scene-schema.md](docs/scene-schema.md) and
[docs/commands.md](docs/commands.md) before writing any script. Do not guess the schema from an
existing demo. When the built-in actions cannot express what a demo needs, extend them —
[docs/extending.md](docs/extending.md). When something behaves oddly,
[docs/troubleshooting.md](docs/troubleshooting.md) probably already knows why.

## The contract

1. **Interview.** Find out what the demo is for and who watches it.
2. **Confirm scope in writing, and stop.** Do not start until they say yes.
3. **Draft it fast.** One file per scene, one subagent per scene, fast dry runs only.
4. **Show the storyboard, and stop.** They correct a draft, not a finished script.
5. **Polish**, and prove it once at the speed it will be recorded.
6. **Hand back** a script whose only missing piece is the human voice.

Step 2 is the one that matters. Everything after it is expensive to redo, because
re-recording narration is the one part you cannot do for them. Step 4 is the cheap second
check: get there in minutes, not after everything is perfect.

## 1. Interview

Ask, briefly:

- What are we demonstrating? Which features, concretely?
- Who is watching, and what do they already know? Assume developers unless told otherwise.
- Is there a tracked list of what shipped — a GitHub project, a milestone?
- Which environment, and is it already running?
- Roughly how long?

Do not ask more than about five questions. If they gave you a feature list up front,
confirm it rather than re-asking.

## 2. Confirm scope

Come back with a scene breakdown and nothing else. No YAML yet.

```
Demo: Checkout flow, for the sales team, ~6 minutes

1. intro          What shipped, in one screen
2. cart           Adding and changing quantities
3. address        The new address picker
4. payment        iDEAL and card
5. confirm        The receipt and the mail
6. outro          What it means for a customer

Out of scope: refunds, the admin side.
```

Say what you are leaving out. That is usually what they correct.

Then stop and wait.

## 3. Draft

You are the lead. You set the demo up, hand each scene to a subagent, and put the pieces
together. The aim of this step is a storyboard in front of the developer as soon as
possible: every scene clean in a **fast** dry run, with a draft line of narration per
beat. Pacing and wording come later. [docs/parallel.md](docs/parallel.md) explains why the
split is safe and where it is not.

### Scaffold

    pnpm run demo:new <id> --scenes intro,cart,address,payment,confirm,outro

Fill in `demos/<id>/demo.yaml`: the app's URL, and the `app.adapter`. Use `generic`
unless the app already has an adapter — see [docs/adapters.md](docs/adapters.md).

Anything specific to *this developer's machine* — their server, their environment code —
goes in `config.local.json` under `demos.<id>`, not in `demo.yaml`. Demos are shared;
machines are not.

If the environment needs a login, `pnpm run auth` once, now. Workers never log in.

Each scene is its own file, `demos/<id>/scenes/<scene>.yaml`, listed in order in
`demos/<id>/scenes.yaml`. Turn every one into a stub before anybody writes a beat:

```yaml
title: The cart
intent: Changing a quantity no longer reloads the page.
serial: true # only if the scene changes data another scene reads or changes
setup:
  - goto: /shop/cart
```

`pnpm run scene:new <scene> --demo <id> --title .. --intent .. --goto .. [--after <scene>]`
adds one later.

Put what every scene needs to know in `demos/<id>/NOTES.md`: the audience, the narration
language, the quirks of the app, which test records a scene may touch. Put verbs several
scenes will need in `demos/<id>/actions.mjs` now; after the fan-out nobody edits that file.

### Check that runs can overlap

Some apps sign an older session out when the same account connects again. Find out once,
with two stubs at the same time:

    pnpm run record --demo <id> --fast --fail-on-warn --scenes <a> &
    pnpm run record --demo <id> --fast --fail-on-warn --scenes <b> & wait

Both clean: fan out. One of them logged out or failing: sessions collide, so run the
workers one after another instead (re-run `pnpm run auth` first if the session is gone).

If the app is slow to start, keep `pnpm run browser --demo <id> --headless` running in the
background; every dry run and `inspect` of the demo then reuses it.

### Fan out: one subagent per scene

Start all of them in **one message with one agent call per scene**, so they run in
parallel. Each owns exactly its scene file. Give every `serial: true` scene to the same
single worker, which writes them one after another. Do not write scenes yourself while
workers run; you are the one who keeps the overview.

The brief, filled in per scene. A worker knows nothing you do not put here:

```
You are writing ONE scene of a scripted screen demo in this repository. Aim for a draft: a
clean fast dry run and one draft line of narration per beat. Do not tune pacing.

Demo:      <id> — <what it is for, who watches, what they already know>
Tone:      <for developers: peer to peer, no basics; name the feature or behaviour plainly>
Scene:     <scene> — <title>
Intent:    <what the viewer should take away, one or two sentences>
Starts at: <URL or screen, and how setup gets there>
Show:      <the things to show, in order>
Leave out: <what is out of scope or belongs to a neighbouring scene>
Data:      <records this scene may change, or "change nothing">
Narration: <language>, one sentence per beat

Your file: demos/<id>/scenes/<scene>.yaml. Edit nothing else. If you need a verb the tool
lacks, put it in demos/<id>/actions/<scene>.mjs (docs/extending.md), never in actions.mjs.

Read first: docs/actions.md, docs/scene-schema.md, demos/<id>/NOTES.md.

Loop:
1. Map the screen. It prints every element as a ready target with its match count:
     pnpm run inspect --demo <id> --url <path>
   --do '<actions>' reaches a state behind clicks, --find <text> narrows the list,
   --check '<target>' counts the matches of one target. docs/commands.md has the rest.
2. Write the beats, with targets taken from that output.
3. pnpm run record --demo <id> --fast --fail-on-warn --scenes <scene>
   Read demos/<id>/out/dryrun.<scene>.json, fix, repeat until the exit code is 0.
4. Once clean, run it again as
     pnpm run storyboard --demo <id> --scenes <scene>
   It must be clean this second time too, or teardown left something behind. Look at
   demos/<id>/out/storyboard/<scene>.<n>.png: every frame must show what its line says.

Rules:
- Never write a selector you have not seen match. Use a target that matches exactly once;
  the first of several matches is taken without a word. Prefer { role, name } and { label }.
- setup must reach the starting screen from anywhere: the scene has to run on its own and
  after any other scene.
- teardown undoes every change the beats made.
- Every beat gets one sentence: why it matters to the viewer, not what is being clicked.
  One idea per beat. No `eval`.
- Only fast runs, only with --scenes <scene>. No real-speed run, no voice or vo: command,
  no `auth`. "Not logged in" means stop and report.
- A run that fails on another scene's file or on actions/<other>.mjs is another worker
  mid-edit: run again.
- If something cannot be shown, leave it out and say so. After three failed attempts at
  the same problem, stop and report it rather than working around it.

Return: clean or not (and the failing action); the beats, id and narration line each;
verbs you added; selector notes worth keeping (duplicates, elements that only exist in
some state); what could not be shown and why; anything teardown cannot undo.
```

### Put it together

When the workers are back:

    pnpm run storyboard --demo <id>

That is the first run of all scenes in order, and it writes
`demos/<id>/out/storyboard.html`: one frame per beat next to its narration. Read the
report and the frames yourself. A clean run is necessary and not sufficient — an action
can succeed and still do the wrong thing. Send a scene that is not right back to a worker
with what is wrong; do not start polishing. Copy the workers' selector notes into
`NOTES.md`.

### Without subagents

The same steps, one scene after another, yourself: stubs first, the worker loop per scene
file, then the storyboard. Do not polish scene one before scene six exists.

### Verify every selector against the running app

**Never write a selector you have not seen match.** Not one. A script full of plausible
selectors is worse than no script, because it fails halfway through a ten-minute
recording rather than immediately.

Check how many times it matches, not just that it does. Every target resolves to its
first match without a word, so a selector matching a hidden duplicate looks perfect until
you watch the video.

`pnpm run inspect --demo <id> --url <path>` lists what is on a screen as targets with
their match counts; take selectors from there. `--check '<target>'` counts a target of your
own, `--screenshot` numbers the listed elements on a picture you can read. When that is not
enough, use Playwright directly, or `pnpm run probe --demo <id>` and ask the developer to
alt-click the elements you need.

Prefer `{ role: ..., name: ... }` and `{ label: ... }`. They survive a restyle and break
when the app actually changes.

### When the tool cannot do it

The built-in verbs are what previous demos happened to need. They are not a fixed
vocabulary, and you are not stuck with them. If this demo needs something they cannot
express, add it — do not contort the script around the gap, and do not reach for `eval`,
which reports `ok` whatever it did.

Smallest thing that fits, in order:

1. a verb in `demos/<id>/actions.mjs` (the lead's) or `demos/<id>/actions/<scene>.mjs`
   (a worker's), loaded automatically, no registration
2. an adapter at `demos/<id>/adapter.mjs`, referenced as `adapter: ./adapter.mjs`
3. a change to `src/`, but only when it would make sense to somebody demoing a different
   app, and only with the docs updated to match. Lead only, never during a fan-out.

[docs/extending.md](docs/extending.md) has the contract. Mention anything you added at
the hand-back, so the developer knows the demo carries code as well as a script.

## 4. Show the storyboard, and stop

Open `demos/<id>/out/storyboard.html` for the developer (or give them the path) and say,
briefly: what each scene shows, what could not be shown, what you are unsure about. Ask
whether the scenes, their order and the tone of the narration are right.

Then stop and wait. Polishing a scene they are about to cut is the time this step saves.

## 5. Polish

- Apply the feedback. Several scenes changed: fan out again, the same brief plus the
  feedback. Re-run `pnpm run storyboard --demo <id>` afterwards.
- Tighten the narration: one sentence per beat, in the developer's language — the
  language of the app and of their brief, not this document's.
- Tune what the viewer sees: highlights on what the line talks about, a `hold` where the
  eye needs time.
- Run the whole thing once at the speed it will be recorded:

      pnpm run record --demo <id> --dry-run --fail-on-warn

  Add `--headed` if the developer wants to watch. A fast run cannot tell you whether the
  app keeps up with real pacing, so this one is not optional. A clean full dry run at real
  speed is the bar. Not "mostly working".
- Produce the read-aloud sheet: `pnpm run vo:sheet --demo <id>`.
- Optional, before they record narration: `pnpm run draft --demo <id>` cuts a quick
  preview video with a synthetic voice.

## 6. Hand back

Tell them:

- what the demo covers, and what you left out
- that the dry run is clean, and how long the script runs
- the two commands they need:

      pnpm run vo:record --demo <id>     # record the narration, one clip per beat
      pnpm run demo --demo <id>          # record the screen and cut the video

Write anything the next person needs into `demos/<id>/NOTES.md`.

## Rules that are not negotiable

**Never invent a selector.** Covered above, and it is still the most common way these
scripts fail.

**Never touch narration after clips exist.** Beat ids are positional: `cart.3` is
the third beat of `cart`. Insert a beat and every clip after it silently belongs to the
wrong line. If the script must change after recording, say so plainly and tell them
which beats need re-recording. `pnpm run vo:check --demo <id>` lists them.

**Never run two things at once that share state.** Fast dry runs of different scenes may
overlap. Real-speed runs, anything with voice, two runs of one scene, and scenes that
change the same data may not.

**Never record for real without a clean dry run.** Recording costs the length of the
demo, plus the developer's time reading narration into a microphone.

**Keep it under twelve minutes.** If the scope does not fit, go back and say so rather
than rushing the pacing.

**Don't narrate the mechanics.** "Klik op Filter" is a caption for something already on
screen. Say why it matters.

**One idea per beat.** A sentence with "and then" in it is two beats.

**Talk to developers as peers.** The default viewer is a technical colleague. They know
software and the product's basics, not every feature, old or new. So introduce a feature
or the problem it solves in one line, then show it. Do not explain what a filter, a grid or
a dropdown is, do not sell, and do not repeat what the screen already shows. "Je kunt nu
eenvoudig…" is filler; say what changed and what it unblocks.

## When something will not work

Say so. A demo with a scene that half-works is worse than a demo with one scene fewer,
because nobody watching knows which parts to trust. If a feature cannot be shown in the
available environment, report it at the hand-back and leave it out.
