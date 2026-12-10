import { readFileSync, readdirSync, existsSync } from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";
import YAML from "yaml";

/**
 * A beat is the atomic unit of the demo: one spoken line plus the actions that should happen
 * while it is spoken. The beat lasts for whichever of the two takes longer, which is what keeps
 * narration and picture in sync without hand-tuned waits.
 */
function normaliseBeat(raw, sceneId, index) {
  const beat = typeof raw === "string" ? { say: raw } : { ...raw };
  beat.id = beat.id ?? `${sceneId}.${index + 1}`;
  beat.say = beat.say ? String(beat.say).replace(/\s+/g, " ").trim() : "";
  beat.do = beat.do ?? beat.actions ?? [];
  if (!Array.isArray(beat.do)) beat.do = [beat.do];
  beat.holdMs = beat.hold ?? 0;
  return beat;
}

const CARD_KINDS = ["title", "stat", "bullets", "quote", "compare"];

/** True for a scene that is only a card: drawn by `render`, never recorded. */
export const isCardScene = (scene) => !!scene.kind;

function normaliseScene(raw, index) {
  const scene = { ...raw };
  scene.id = scene.id ?? `scene-${index + 1}`;
  if (scene.kind != null && !CARD_KINDS.includes(scene.kind))
    throw new Error(
      `Scene "${scene.id}" has kind "${scene.kind}". A card scene is one of: ${CARD_KINDS.join(", ")}.`,
    );
  if (scene.kind) scene.heading = scene.title ?? null;
  scene.title = scene.title ?? scene.id;
  scene.items = (scene.items ?? []).map(String);
  scene.setup = scene.setup ?? [];
  scene.teardown = scene.teardown ?? [];
  scene.beats = (scene.beats ?? []).map((beat, i) =>
    normaliseBeat(beat, scene.id, i),
  );
  return scene;
}

const shown = (path) => relative(process.cwd(), path) || path;

function readSceneFile(entry, script) {
  const from = shown(script);
  if (typeof entry.file !== "string" || !entry.file.trim())
    throw new Error(`${from}: \`file\` must be the path of a scene file.`);
  const extra = Object.keys(entry).filter((key) => key !== "file");
  if (extra.length)
    throw new Error(
      `${from}: the entry for ${entry.file} also sets ${extra.join(", ")}. ` +
        "A `file` entry holds nothing else; put those fields in the scene file.",
    );

  const path = join(dirname(script), entry.file);
  if (!existsSync(path))
    throw new Error(
      `${from} lists ${entry.file}, but ${shown(path)} does not exist. ` +
        "Create it with `pnpm run scene:new`, or remove the entry.",
    );
  let scene;
  try {
    scene = YAML.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${shown(path)} is not valid YAML: ${error.message}`);
  }
  if (
    !scene ||
    typeof scene !== "object" ||
    Array.isArray(scene) ||
    scene.scenes
  )
    throw new Error(
      `${shown(path)} must hold exactly one scene: \`title\`, \`setup\`, \`beats\` at the top level, no \`scenes:\` list.`,
    );

  const id = basename(path, extname(path));
  if (scene.id != null && String(scene.id) !== id)
    throw new Error(
      `${shown(path)} says \`id: ${scene.id}\`, but a scene file is named after its scene. ` +
        `Rename the file to ${scene.id}.yaml or drop the id.`,
    );
  return { ...scene, id, file: entry.file };
}

/** Where the script lives: the demo's scenes.yaml, or `file` as given or inside the demo folder. */
export function scriptPath(config, file) {
  const dir = config.paths.scenes;
  if (!file) return join(dir, "scenes.yaml");
  return existsSync(file) ? file : join(dir, file);
}

export function loadScript(config, file) {
  const path = scriptPath(config, file);
  const from = shown(path);
  const doc = YAML.parse(readFileSync(path, "utf8")) ?? {};
  if (doc.scenes != null && !Array.isArray(doc.scenes))
    throw new Error(`${from}: \`scenes\` must be a list.`);

  doc.scenes = (doc.scenes ?? []).map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new Error(
        `${from}: scene ${index + 1} must be a scene or \`file: scenes/<id>.yaml\`.`,
      );
    return normaliseScene(
      "file" in entry ? readSceneFile(entry, path) : entry,
      index,
    );
  });

  const seen = new Map();
  for (const scene of doc.scenes) {
    const where = scene.file ?? "inline";
    if (seen.has(scene.id))
      throw new Error(
        `${from}: scene id "${scene.id}" is used twice (${seen.get(scene.id)} and ${where}). ` +
          "Scene ids name the clips and the segments, so they must be unique.",
      );
    seen.set(scene.id, where);
  }
  doc.path = path;
  return doc;
}

export function listScripts(config) {
  return readdirSync(config.paths.scenes).filter(
    (f) => f.endsWith(".yaml") || f.endsWith(".yml"),
  );
}

export function selectScenes(script, filter) {
  if (!filter) return script.scenes;
  const wanted = new Set(filter.split(",").map((s) => s.trim()));
  const selected = script.scenes.filter((s) => wanted.has(s.id));
  const missing = [...wanted].filter(
    (id) => !script.scenes.some((s) => s.id === id),
  );
  if (missing.length)
    throw new Error(`Unknown scene id(s): ${missing.join(", ")}`);
  return selected;
}

/** Every spoken line in the script, in order, deduplicated for the TTS cache. */
export function collectNarration(script) {
  const lines = [];
  for (const scene of script.scenes) {
    for (const beat of scene.beats) {
      if (beat.say)
        lines.push({ sceneId: scene.id, beatId: beat.id, text: beat.say });
    }
  }
  return lines;
}
