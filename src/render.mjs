import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg, probeDuration } from "./shell.mjs";
import { compose } from "./compose/index.mjs";

const pad = (n, width = 2) => String(n).padStart(width, "0");

function timecode(ms, separator = ",") {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms % 1000, 3)}`;
}

/**
 * Lays every narration clip onto a silent bed at the exact offset it was spoken at during the take.
 * The recorder waited for each clip's real duration, so the result stays in sync with the picture
 * without any manual nudging.
 */
async function buildSceneAudio(config, scene, outFile) {
  const spoken = scene.beats.filter((b) => b.audio && existsSync(b.audio));
  const videoMs = await probeDuration(scene.file);

  if (!spoken.length) {
    await ffmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
      "-t",
      String(videoMs / 1000),
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      outFile,
    ]);
    return outFile;
  }

  const inputs = [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=channel_layout=stereo:sample_rate=48000",
  ];
  const filters = [];
  const labels = ["[0:a]"];
  spoken.forEach((beat, i) => {
    inputs.push("-i", beat.audio);
    const delay = Math.max(0, Math.round(beat.offsetMs));
    filters.push(`[${i + 1}:a]aresample=48000,adelay=${delay}|${delay}[s${i}]`);
    labels.push(`[s${i}]`);
  });
  filters.push(
    `${labels.join("")}amix=inputs=${labels.length}:normalize=0:dropout_transition=0[out]`,
  );

  await ffmpeg([
    ...inputs,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[out]",
    "-t",
    String(videoMs / 1000),
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    outFile,
  ]);
  return outFile;
}

/** Produces the final video: a version 2 timeline is composed, an older take is only stitched. */
export async function render(config, timeline, { order, script } = {}) {
  if (timeline.version === 2) return compose(config, timeline, { order, script });
  return stitch(config, timeline, { order });
}

async function stitch(config, timeline, { order }) {
  const scenes = order
    .map((id) => ({ id, ...timeline.scenes[id] }))
    .filter((scene) => {
      if (!scene.file || !existsSync(scene.file)) {
        console.warn(
          `⚠️  no recording for scene '${scene.id}' — skipping it in the final cut.`,
        );
        return false;
      }
      return true;
    });
  if (!scenes.length)
    throw new Error("Nothing to render: no recorded scenes found.");

  mkdirSync(config.paths.out, { recursive: true });
  const [width, height] = (config.output.resolution ?? "1920x1080")
    .split("x")
    .map(Number);
  const fps = config.capture.fps;

  const inputs = [];
  const filters = [];
  const concatLabels = [];
  let index = 0;

  for (const scene of scenes) {
    const audioFile = join(config.paths.segments, `${scene.id}.audio.m4a`);
    await buildSceneAudio(config, scene, audioFile);
    inputs.push("-i", scene.file, "-i", audioFile);
    const v = index;
    const a = index + 1;
    filters.push(
      `[${v}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps}[v${v}]`,
    );
    filters.push(`[${a}:a]aresample=48000,asetpts=N/SR/TB[a${v}]`);
    concatLabels.push(`[v${v}][a${v}]`);
    index += 2;
  }
  filters.push(
    `${concatLabels.join("")}concat=n=${scenes.length}:v=1:a=1[vout][aout]`,
  );

  const chapters = await writeSidecars(config, scenes);
  const finalFile = join(config.paths.out, config.output.finalName);

  await ffmpeg([
    ...inputs,
    "-i",
    chapters,
    "-map_metadata",
    String(index),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[vout]",
    "-map",
    "[aout]",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "-y",
    finalFile,
  ]);

  return finalFile;
}

/** Writes an ffmetadata chapter file (used in the mux) plus an .srt for accessibility/review. */
async function writeSidecars(config, scenes) {
  const meta = [";FFMETADATA1"];
  const srt = [];
  let cursor = 0;
  let cue = 0;

  for (const scene of scenes) {
    const durationMs = await probeDuration(scene.file);
    meta.push(
      "[CHAPTER]",
      "TIMEBASE=1/1000",
      `START=${Math.round(cursor)}`,
      `END=${Math.round(cursor + durationMs)}`,
      `title=${scene.title}`,
    );
    for (const beat of scene.beats) {
      if (!beat.text) continue;
      cue += 1;
      const start = cursor + beat.offsetMs;
      const end = start + Math.max(beat.audioMs || 0, 1200);
      srt.push(
        `${cue}`,
        `${timecode(start)} --> ${timecode(end)}`,
        beat.text,
        "",
      );
    }
    cursor += durationMs;
  }

  const chaptersFile = join(config.paths.out, "chapters.txt");
  writeFileSync(chaptersFile, meta.join("\n"));
  writeFileSync(join(config.paths.out, "captions.srt"), srt.join("\n"));
  writeFileSync(
    join(config.paths.out, "chapters.md"),
    scenes
      .map(
        (s, i) =>
          `${i + 1}. ${s.title}${s.items?.length ? ` — #${s.items.join(", #")}` : ""}`,
      )
      .join("\n"),
  );
  return chaptersFile;
}
