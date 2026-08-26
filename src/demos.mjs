import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { rootPath, listDemos } from "./config.mjs";

const DEMO_YAML = (id, title) => `# Everything that makes this demo this demo. Tool-wide defaults live in ../../config.json,
# machine-specific overrides (your own server, your microphone) in ../../config.local.json.

title: ${title}
description: >
  One or two sentences on what this demo shows and who it is for.

target:
  # Where the demo runs. If this is a machine of your own, put it in config.local.json under
  # demos.${id} instead, so a colleague can run the same demo against their environment.
  baseUrl: http://localhost:3000
  startPath: /
  # Optional second landing point, reachable in a scene as "goto: view".
  # viewPath: /some/deep/link

app:
  # 'generic' drives any web app: plain navigation, optional readiness and login selectors.
  # See docs/adapters.md before reaching for anything else.
  adapter: generic
  readySelector: null
  loginSelector: null

output:
  finalName: ${id}.mp4
`;

const SCENES_YAML = (title) => `title: ${title}
subtitle: ""

# A scene is a chapter of the video: one card, one topic, a handful of beats.
# A beat is one narrated sentence and the actions that happen while it is spoken.
# Keep the whole thing under about twelve minutes; nobody watches more.

scenes:
  - id: intro
    title: What this is
    beats:
      - say: Replace this with the first line of narration.
        do:
          - goto: start
          - waitFor: "body"
`;

const NOTES = (title) => `# ${title}

Why this demo exists, what it deliberately leaves out, and anything the next person
needs to know before re-recording it.

## Re-recording

    pnpm run record --demo <id> --dry-run --fail-on-warn
    pnpm run vo:record --demo <id>
    pnpm run demo --demo <id>
`;

/** Scaffolds demos/<id>. Deliberately sparse: an empty script is easier to fill than to unpick. */
export function newDemo(id, { title } = {}) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id))
    throw new Error(
      `"${id}" is not a usable demo id. Use lowercase letters, digits and dashes.`,
    );
  const dir = rootPath("demos", id);
  if (existsSync(dir))
    throw new Error(`demos/${id} already exists. Pick another id.`);

  const name = title ?? id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  mkdirSync(join(dir, "voice"), { recursive: true });
  writeFileSync(join(dir, "demo.yaml"), DEMO_YAML(id, name));
  writeFileSync(join(dir, "scenes.yaml"), SCENES_YAML(name));
  writeFileSync(join(dir, "NOTES.md"), NOTES(name));
  return { id, dir };
}

export function printDemos(currentId) {
  const demos = listDemos();
  if (!demos.length) {
    console.log("No demos yet. Create one with `pnpm run demo:new <id>`.");
    return;
  }
  for (const id of demos)
    console.log(`${id === currentId ? "▸" : " "} ${id}`);
}
