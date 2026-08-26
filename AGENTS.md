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
3. **Build it autonomously.** Drive the app, write the script, dry-run it clean.
4. **Hand back** a script whose only missing piece is the human voice.

Step 2 is the one that matters. Everything after it is expensive to redo, because
re-recording narration is the one part you cannot do for them.

## 1. Interview

Ask, briefly:

- What are we demonstrating? Which features, concretely?
- Who is watching, and what do they already know?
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

## 3. Build

### Scaffold

    pnpm run demo:new <id>

Fill in `demos/<id>/demo.yaml`: the app's URL, and the `app.adapter`. Use `generic`
unless the app already has an adapter — see [docs/adapters.md](docs/adapters.md).

Anything specific to *this developer's machine* — their server, their environment code —
goes in `config.local.json` under `demos.<id>`, not in `demo.yaml`. Demos are shared;
machines are not.

### Verify every selector against the running app

**Never write a selector you have not seen match.** Not one. A script full of plausible
selectors is worse than no script, because it fails halfway through a ten-minute
recording rather than immediately.

Check how many times it matches, not just that it does. Every target resolves to its
first match without a word, so a selector matching a hidden duplicate looks perfect until
you watch the video.

Open the app and check. If the environment needs a login, `pnpm run auth` once. Use
Playwright directly, or `pnpm run probe --demo <id>` and ask the developer to alt-click
the elements you need.

Prefer `{ role: ..., name: ... }` and `{ label: ... }`. They survive a restyle and break
when the app actually changes.

### Write the script

Scene by scene, and dry-run each one as you finish it rather than all of them at the
end:

    pnpm run record --demo <id> --dry-run --headed --fail-on-warn --scenes <scene>

Read `demos/<id>/out/dryrun.json` for the verdict and the console for the detail: the report
says which action failed and why, the console prints the action's full YAML. Fix and repeat
until the exit code is zero.

Then the whole thing:

    pnpm run record --demo <id> --dry-run --headed --fail-on-warn

A clean full dry run is the bar. Not "mostly working".

A clean run is necessary and not sufficient. An action can succeed and still do the wrong
thing — the first of several matches, a menu that opened somewhere off screen. Watch the
browser while it walks.

### Narration

Write it as you go, one sentence per beat, in the developer's language — match the
language of the app and of their brief, not this document's.

Then produce the read-aloud sheet:

    pnpm run vo:sheet --demo <id>

### When the tool cannot do it

The built-in verbs are what previous demos happened to need. They are not a fixed
vocabulary, and you are not stuck with them. If this demo needs something they cannot
express, add it — do not contort the script around the gap, and do not reach for `eval`,
which reports `ok` whatever it did.

Smallest thing that fits, in order:

1. a verb in `demos/<id>/actions.mjs`, loaded automatically, no registration
2. an adapter at `demos/<id>/adapter.mjs`, referenced as `adapter: ./adapter.mjs`
3. a change to `src/`, but only when it would make sense to somebody demoing a different
   app, and only with the docs updated to match

[docs/extending.md](docs/extending.md) has the contract. Mention anything you added at
the hand-back, so the developer knows the demo carries code as well as a script.

## 4. Hand back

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

**Never record for real without a clean dry run.** Recording costs the length of the
demo, plus the developer's time reading narration into a microphone.

**Keep it under twelve minutes.** If the scope does not fit, go back and say so rather
than rushing the pacing.

**Don't narrate the mechanics.** "Klik op Filter" is a caption for something already on
screen. Say why it matters.

**One idea per beat.** A sentence with "and then" in it is two beats.

## When something will not work

Say so. A demo with a scene that half-works is worse than a demo with one scene fewer,
because nobody watching knows which parts to trust. If a feature cannot be shown in the
available environment, report it at the hand-back and leave it out.
