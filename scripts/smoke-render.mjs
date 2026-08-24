import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import { loadConfig } from "../src/config.mjs";
import { render } from "../src/render.mjs";
import { ffmpeg, probeDuration } from "../src/shell.mjs";

/**
 * Renders the intro scene against a synthetic video segment, so the audio muxing and stitching can
 * be verified without a running Profit Web environment.
 */
const config = loadConfig();
mkdirSync(config.paths.segments, { recursive: true });

const manifest = JSON.parse(
  readFileSync(join(config.paths.audio, "manifest.json"), "utf8"),
);
const byText = new Map(
  Object.entries(manifest).map(([key, value]) => [
    value.text,
    { file: join(config.paths.audio, `${key}.mp3`), ms: value.durationMs },
  ]),
);

const script = YAML.parse(
  readFileSync(join(config.paths.scenes, "weergave.yaml"), "utf8"),
);
const scene = script.scenes[0];

let offset = 1500;
const beats = scene.beats.map((beat, i) => {
  const text = String(beat.say).replace(/\s+/g, " ").trim();
  const audio = byText.get(text);
  const entry = {
    id: `smoke.${i}`,
    offsetMs: offset,
    durationMs: (audio?.ms ?? 1500) + 400,
    text,
    audio: audio?.file ?? null,
    audioMs: audio?.ms ?? 0,
  };
  offset += entry.durationMs;
  return entry;
});

const segment = join(config.paths.segments, "smoke.mp4");
await ffmpeg([
  "-y",
  "-f",
  "lavfi",
  "-i",
  `testsrc=size=1600x900:rate=30:duration=${Math.ceil(offset / 1000) + 2}`,
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  segment,
]);

const timeline = {
  scenes: { smoke: { title: scene.title, items: [], file: segment, beats } },
};
writeFileSync(
  join(config.paths.out, "timeline.smoke.json"),
  JSON.stringify(timeline, null, 2),
);

const file = await render(config, timeline, { order: ["smoke"] });
console.log(`rendered ${file} (${(await probeDuration(file)) / 1000}s)`);
