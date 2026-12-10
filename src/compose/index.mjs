import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg } from "../shell.mjs";
import { mixSoundtrack } from "./audio.mjs";
import { prepareBackdrop } from "./backdrop.mjs";
import { buildVoiceTrack } from "../tts.mjs";
import { still, timed } from "./captions.mjs";
import {
  cardPage,
  chapterModel,
  composeCard,
  infoScene,
  introModel,
  outroModel,
} from "./cards.mjs";
import { progressLabel, progressLabelHeight, progressParts } from "./html.mjs";
import { computeLayout } from "./layout.mjs";
import { probeVideo } from "./media.mjs";
import { createPainter, pruneCache } from "./paint.mjs";
import { composeScene, windowTitle } from "./scene.mjs";
import { resolveTheme, scaleTheme } from "./theme.mjs";

const XFADE = {
  fade: "fade",
  crossfade: "fade",
  slide: "slideleft",
  "slide-up": "slideup",
  zoom: "zoomin",
  wipe: "smoothleft",
  blur: "hblur",
  circle: "circleopen",
  "fade-black": "fadeblack",
};

const pad = (n, width = 2) => String(n).padStart(width, "0");

function timecode(ms, separator = ",") {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(Math.round(ms % 1000), 3)}`;
}

const clock = (ms) =>
  `${Math.floor(ms / 60000)}:${pad(Math.floor((ms % 60000) / 1000))}`;

function silentTailMs(scene) {
  const lastWord = Math.max(
    0,
    ...scene.beats.map((b) => b.offsetMs + (b.audio ? b.audioMs || 0 : 0)),
  );
  return Math.max(0, scene.durationMs - lastWord);
}

const timedKinds = ["scene", "info"];

async function narrateCards(config, entries) {
  const lines = entries
    .filter((entry) => entry.written)
    .flatMap(({ written }) =>
      written.beats
        .filter((beat) => beat.say)
        .map((beat) => ({ sceneId: written.id, beatId: beat.id, text: beat.say })),
    );
  if (!lines.length) return null;
  try {
    return await buildVoiceTrack(config, lines, { allowTtsGaps: true });
  } catch (error) {
    console.warn(
      `⚠️  no narration for the card scenes (${error.message.split("\n")[0]}) — they keep their length but stay silent.`,
    );
    return null;
  }
}

async function planCut(ctx, entries, voice) {
  const { fps, theme } = ctx;
  const scenes = entries.filter((entry) => entry.scene).map((entry) => entry.scene);
  const toFrames = (ms) => Math.round((ms * fps) / 1000);
  const overlap =
    theme.transition.type === "none" ? 0 : toFrames(theme.transition.durationMs);

  const clips = [];
  const intro = await introModel(ctx, scenes);
  if (intro) clips.push({ kind: "intro", model: intro, title: intro.title });
  let number = 0;
  for (const entry of entries) {
    if (entry.written) {
      clips.push({ kind: "info", scene: infoScene(ctx, entry.written, voice) });
      continue;
    }
    number += 1;
    const model = chapterModel(ctx, entry.scene, number, scenes.length);
    if (model) clips.push({ kind: "chapter", model, scene: entry.scene });
    clips.push({ kind: "scene", scene: entry.scene, number, total: scenes.length });
  }
  const outro = await outroModel(ctx, scenes);
  if (outro) clips.push({ kind: "outro", model: outro, title: outro.title });

  const holdMs = ((overlap + 1) * 1000) / fps;
  clips.forEach((clip, index) => {
    const before = clips[index - 1];
    const next = clips[index + 1];
    const preview = (scene, shown, rest) => ({
      scene,
      number: shown,
      total: scenes.length,
      bar: windowTitle(ctx, scene),
      holdMs,
      ...rest,
    });
    if (clip.kind === "intro" && clip.model.hero && scenes.length)
      clip.preview = preview(scenes[0], 1, {
        enter: true,
        land: next?.kind === "scene",
      });
    if (clip.kind === "chapter" && clip.model.floats)
      clip.preview = preview(clip.scene, next.number, {
        enter: !(before?.kind === "intro" && before.preview),
        land: true,
      });
    clip.continuous =
      !!before?.preview && (before.preview.land || clip.preview?.enter === false);
  });

  let start = 0;
  clips.forEach((clip, index) => {
    const first = index === 0;
    const last = index === clips.length - 1;
    if (timedKinds.includes(clip.kind)) {
      const body = toFrames(clip.scene.durationMs);
      clip.headFrames = first ? 0 : overlap;
      clip.tailFrames = last
        ? 0
        : Math.max(0, overlap - Math.floor((silentTailMs(clip.scene) * fps) / 1000));
      clip.frames = clip.headFrames + body + clip.tailFrames;
    } else {
      clip.frames = Math.max(toFrames(clip.model.durationMs), 2 * overlap + fps);
    }
    clip.startFrame = start;
    start += clip.frames - (last ? 0 : overlap);
  });

  const ms = (frames) => (frames * 1000) / fps;
  for (const clip of clips) {
    clip.startMs = ms(clip.startFrame);
    clip.endMs = ms(clip.startFrame + clip.frames);
    if (timedKinds.includes(clip.kind))
      clip.zeroMs = ms(clip.startFrame + clip.headFrames);
  }
  const plan = { clips, overlap, totalFrames: start, totalMs: ms(start) };
  plan.chapters = chaptersOf(plan);
  return plan;
}

function chaptersOf(plan) {
  const chapters = [];
  plan.clips.forEach((clip, index) => {
    if (clip.kind === "chapter" || clip.kind === "info") return;
    const opener = plan.clips[index - 1];
    const startMs =
      clip.kind === "scene" && opener?.kind === "chapter"
        ? opener.startMs
        : clip.startMs;
    chapters.push({ startMs, title: clip.scene?.title ?? clip.title, clip });
  });
  chapters.forEach((chapter, index) => {
    chapter.endMs = chapters[index + 1]?.startMs ?? plan.totalMs;
  });
  return chapters;
}

async function writeSidecars(config, plan) {
  const meta = [";FFMETADATA1"];
  const srt = [];
  const list = [];
  let cue = 0;

  const chapters = plan.chapters;
  for (const chapter of chapters) {
    meta.push(
      "[CHAPTER]",
      "TIMEBASE=1/1000",
      `START=${Math.round(chapter.startMs)}`,
      `END=${Math.round(chapter.endMs)}`,
      `title=${String(chapter.title).replace(/([=;#\\\n])/g, "\\$1")}`,
    );
  }

  for (const clip of plan.clips) {
    if (!timedKinds.includes(clip.kind)) continue;
    const scene = clip.scene;
    const chapter = chapters.find((c) => c.clip === clip);
    if (chapter)
      list.push(
        `${list.length + 1}. ${scene.title}` +
          `${scene.items?.length ? ` — #${scene.items.join(", #")}` : ""} · ${clock(chapter.startMs)}`,
      );
    for (const beat of scene.beats) {
      if (!beat.text) continue;
      cue += 1;
      const start = clip.zeroMs + beat.offsetMs;
      const end = start + Math.max(beat.audioMs || 0, 1200);
      srt.push(`${cue}`, `${timecode(start)} --> ${timecode(end)}`, beat.text, "");
    }
  }

  const chaptersFile = join(config.paths.out, "chapters.txt");
  writeFileSync(chaptersFile, meta.join("\n"));
  writeFileSync(join(config.paths.out, "captions.srt"), srt.join("\n"));
  writeFileSync(join(config.paths.out, "chapters.md"), list.join("\n"));
  return chaptersFile;
}

function joinClips(plan, theme, fps, filters) {
  const name = XFADE[theme.transition.type] ?? theme.transition.type;
  plan.clips.forEach((_, i) =>
    filters.push(`[${i}:v]fps=${fps},format=yuv420p,settb=1/${fps},setsar=1[c${i}]`),
  );
  if (plan.clips.length === 1) return "c0";
  if (!plan.overlap) {
    filters.push(
      `${plan.clips.map((_, i) => `[c${i}]`).join("")}concat=n=${plan.clips.length}:v=1:a=0[joined]`,
    );
    return "joined";
  }
  let label = "c0";
  for (let i = 1; i < plan.clips.length; i += 1) {
    const offset = plan.clips[i].startFrame / fps;
    filters.push(
      `[${label}][c${i}]xfade=transition=${plan.clips[i].continuous ? "fade" : name}:duration=${(plan.overlap / fps).toFixed(4)}:offset=${offset.toFixed(4)}[x${i}]`,
    );
    label = `x${i}`;
  }
  return label;
}

/** Renders a version 2 timeline: composed scenes and cards, joined under one soundtrack. */
export async function compose(config, timeline, { order, script }) {
  const [width, height] = (config.output.resolution ?? "1920x1080")
    .split("x")
    .map(Number);
  const theme = scaleTheme(resolveTheme(config), height / 1080);
  const output = { width, height };
  const fps = config.capture.fps;
  const cacheDir = join(config.paths.out, "cache");
  mkdirSync(cacheDir, { recursive: true });

  const written = new Map((script?.scenes ?? []).map((scene) => [scene.id, scene]));
  const entries = [];
  for (const id of order) {
    if (written.get(id)?.kind) {
      entries.push({ written: written.get(id) });
      continue;
    }
    const scene = { id, events: [], beats: [], ...timeline.scenes[id] };
    if (!scene.file || !existsSync(scene.file)) {
      console.warn(`⚠️  no recording for scene '${id}' — skipping it in the final cut.`);
      continue;
    }
    const info = await probeVideo(scene.file);
    scene.durationMs = info.durationMs;
    scene.width = info.width;
    entries.push({ scene });
  }
  if (!entries.length)
    throw new Error("Nothing to render: no recorded scenes found.");

  const viewport = timeline.viewport ?? config.browser.viewport;
  const painter = createPainter(cacheDir, output);
  const ctx = {
    config,
    theme,
    script,
    output,
    fps,
    viewport,
    painter,
    layout: computeLayout(theme, output, viewport),
    title: timeline.title ?? script?.title ?? config.title,
    subtitle: timeline.subtitle ?? script?.subtitle,
  };

  try {
    ctx.backdrop = await prepareBackdrop(painter, theme, output);
    const plan = await planCut(ctx, entries, await narrateCards(config, entries));

    for (const clip of plan.clips) {
      const label = clip.scene?.title ?? clip.title;
      console.log(`  ${clip.kind.padEnd(8)} ${clock(clip.startMs)}  ${label}`);
      const headMs = ((clip.headFrames ?? 0) * 1000) / fps;
      clip.file =
        clip.kind === "scene"
          ? await composeScene(ctx, clip.scene, {
              number: clip.number,
              total: clip.total,
              headFrames: clip.headFrames,
              frames: clip.frames,
            })
          : await composeCard(
              ctx,
              await cardPage(ctx, clip),
              clip.frames,
              clip.kind === "info" ? { scene: clip.scene, headMs } : null,
            );
    }

    const sceneClips = plan.clips.filter((clip) => clip.kind === "scene");
    const spokenClips = plan.clips.filter((clip) => timedKinds.includes(clip.kind));
    const soundtrack = await mixSoundtrack(
      ctx,
      {
        totalMs: plan.totalMs,
        spoken: spokenClips.flatMap((clip) =>
          clip.scene.beats
            .filter((beat) => beat.audio && existsSync(beat.audio))
            .map((beat) => ({ file: beat.audio, atMs: clip.zeroMs + beat.offsetMs })),
        ),
        whooshes: plan.overlap ? plan.clips.slice(1).map((clip) => clip.startMs) : [],
        clicks: sceneClips.flatMap((clip) =>
          clip.scene.events
            .filter((event) => event.type === "click")
            .flatMap((event) => {
              const at = clip.zeroMs + event.t;
              return event.count === 2 ? [at, at + 140] : [at];
            }),
        ),
      },
      join(cacheDir, "soundtrack.wav"),
    );

    const inputs = plan.clips.flatMap((clip) => ["-i", clip.file]);
    const filters = [];
    let label = joinClips(plan, theme, fps, filters);
    let count = plan.clips.length;

    if (theme.progress.show) {
      const bar = theme.progress.height;
      const parts = progressParts(
        theme,
        output,
        (theme.progress.segments ? plan.chapters : plan.chapters.filter((c) => c.clip.kind === "scene"))
          .slice(1)
          .map((chapter) => chapter.startMs / plan.totalMs),
      );
      const clip = { x: 0, y: 0, width, height: bar };
      const top = theme.progress.position === "top";
      const y = top ? 0 : height - bar;
      const total = (plan.totalMs / 1000).toFixed(4);
      const layers = [
        [parts.track, "0"],
        [parts.fill, `-W+W*min(1,t/${total})`],
        [parts.ticks, "0"],
      ];
      for (const [html, x] of layers) {
        inputs.push("-i", await painter.still(html, { clip }));
        filters.push(`[${label}][${count}:v]overlay=x='${x}':y=${y}[p${count}]`);
        label = `p${count}`;
        count += 1;
      }

      const labelled = theme.progress.labels
        ? plan.chapters.filter((chapter) => chapter.clip.kind === "scene")
        : [];
      const room = progressLabelHeight(output);
      const graph = {
        filter: (text) => filters.push(text),
      };
      for (const chapter of labelled) {
        const html = progressLabel(theme, output, {
          number: chapter.clip.number,
          title: chapter.title,
          from: chapter.startMs / plan.totalMs,
          to: chapter.endMs / plan.totalMs,
        });
        inputs.push(
          "-framerate",
          String(fps),
          "-i",
          await painter.still(html, { clip: { x: 0, y: 0, width, height: room } }),
        );
        const start = chapter.startMs / 1000 + 0.3;
        timed(graph, fps, still(count, fps), `pl${count}`, {
          start,
          end: Math.min(start + 2.6, chapter.endMs / 1000 - 0.2),
        });
        filters.push(
          `[${label}][pl${count}]overlay=x=0:y=${top ? bar + 2 : height - bar - room - 2}:eof_action=pass[p${count}]`,
        );
        label = `p${count}`;
        count += 1;
      }
    }

    const chapters = await writeSidecars(config, plan);
    const finalFile = join(config.paths.out, config.output.finalName);
    await ffmpeg([
      ...inputs,
      "-i",
      soundtrack,
      "-i",
      chapters,
      "-map_metadata",
      String(count + 1),
      "-filter_complex",
      filters.join(";"),
      "-map",
      `[${label}]`,
      "-map",
      `${count}:a`,
      "-frames:v",
      String(plan.totalFrames),
      "-c:v",
      "libx264",
      "-preset",
      config.output.preset ?? "medium",
      "-crf",
      String(config.output.crf ?? 18),
      "-pix_fmt",
      "yuv420p",
      "-colorspace",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "-y",
      finalFile,
    ]);
    pruneCache(cacheDir, [...plan.clips.map((clip) => clip.file), ...painter.used]);
    return finalFile;
  } finally {
    await painter.close();
  }
}
