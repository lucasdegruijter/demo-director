import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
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

function normaliseScene(raw, index) {
  const scene = { ...raw };
  scene.id = scene.id ?? `scene-${index + 1}`;
  scene.title = scene.title ?? scene.id;
  scene.items = (scene.items ?? []).map(String);
  scene.setup = scene.setup ?? [];
  scene.teardown = scene.teardown ?? [];
  scene.beats = (scene.beats ?? []).map((beat, i) =>
    normaliseBeat(beat, scene.id, i),
  );
  return scene;
}

export function loadScript(config, file) {
  const dir = config.paths.scenes;
  const path = file
    ? existsSync(file)
      ? file
      : join(dir, file)
    : join(dir, "weergave.yaml");
  const doc = YAML.parse(readFileSync(path, "utf8"));
  doc.scenes = (doc.scenes ?? []).map(normaliseScene);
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
