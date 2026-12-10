import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import YAML from "yaml";
import { rootPath, listDemos, loadConfig } from "./config.mjs";
import { loadScript, scriptPath } from "./scenes.mjs";

const ID = /^[a-z0-9][a-z0-9-]*$/;
const titleFrom = (id) =>
  id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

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

# The order of the video. Each scene lives in a file of its own under scenes/, named after
# its id; add one with \`pnpm run scene:new <id>\`.
scenes: []
`;

const SCENE_YAML = ({ title, intent, goto }) =>
  `${YAML.stringify({ title, ...(intent ? { intent } : {}) })}
# Off camera. Must bring the app to where the first beat expects it, whatever ran before.
setup:
  - goto: ${YAML.stringify(goto).trim()}

# One narrated sentence per beat, and what happens while it is spoken.
beats: []

# Off camera. Undo whatever the beats changed.
teardown: []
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
export function newDemo(id, { title, scenes = [] } = {}) {
  if (!ID.test(id))
    throw new Error(
      `"${id}" is not a usable demo id. Use lowercase letters, digits and dashes.`,
    );
  const unusable = scenes.filter((s, i) => !ID.test(s) || scenes.indexOf(s) !== i);
  if (unusable.length)
    throw new Error(
      `Unusable or repeated scene id(s): ${unusable.join(", ")}. Use lowercase letters, digits and dashes.`,
    );
  const dir = rootPath("demos", id);
  if (existsSync(dir))
    throw new Error(`demos/${id} already exists. Pick another id.`);

  const name = title ?? titleFrom(id);
  mkdirSync(join(dir, "voice"), { recursive: true });
  mkdirSync(join(dir, "scenes"));
  writeFileSync(join(dir, "demo.yaml"), DEMO_YAML(id, name));
  writeFileSync(join(dir, "scenes.yaml"), SCENES_YAML(name));
  writeFileSync(join(dir, "NOTES.md"), NOTES(name));
  const config = scenes.length && loadConfig({ demo: id });
  for (const scene of scenes) newScene(config, scene);
  return { id, dir };
}

/** Adds scenes/<id>.yaml and lists it in the script, after `after` or at the end. */
export function newScene(config, id, { title, intent, goto, after, script } = {}) {
  if (!ID.test(id ?? ""))
    throw new Error(
      `"${id ?? ""}" is not a usable scene id. Use lowercase letters, digits and dashes.`,
    );
  const existing = loadScript(config, script).scenes.map((s) => s.id);
  if (existing.includes(id))
    throw new Error(`Scene "${id}" already exists in demos/${config.demo.id}.`);
  if (after != null && !existing.includes(after))
    throw new Error(
      `--after ${after}: no such scene. There are: ${existing.join(", ") || "none yet"}.`,
    );

  const path = scriptPath(config, script);
  const file = `scenes/${id}.yaml`;
  const scenePath = join(dirname(path), file);
  if (existsSync(scenePath))
    throw new Error(
      `${file} already exists but the script does not list it. Add \`- file: ${file}\` by hand.`,
    );

  const doc = YAML.parseDocument(readFileSync(path, "utf8"));
  if (!YAML.isSeq(doc.get("scenes"))) doc.set("scenes", doc.createNode([]));
  const list = doc.get("scenes");
  // An empty list is written as `[]`, and entries added to it would stay on that one line.
  list.flow = false;
  const entry = doc.createNode({ file });
  if (after == null) list.add(entry);
  else list.items.splice(existing.indexOf(after) + 1, 0, entry);

  mkdirSync(dirname(scenePath), { recursive: true });
  writeFileSync(
    scenePath,
    SCENE_YAML({ title: title ?? titleFrom(id), intent, goto: goto ?? "start" }),
  );
  writeFileSync(path, doc.toString({ lineWidth: 0 }));
  return { id, file: scenePath };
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
