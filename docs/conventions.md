# Conventions

- Code and comments in English. Narration and anything a user reads follows the demo's own
  language.
- Comment sparingly, and only to explain **why**. The what is already there.
- No TypeScript, no build step, no new dependencies without a good reason.
- A formatter runs over `src/*.mjs`, `scripts/*.mjs`, `demos/*/*.yaml` and `config.json`. Re-read a
  file before editing it again after a previous change.
- Anything app-specific lives in `src/adapters/`. If the name of an application appears anywhere
  else under `src/`, it is in the wrong place.
- Anything demo-specific lives in `demos/<id>/`. Anything machine-specific lives in
  `config.local.json`. Neither belongs in `config.json`.
