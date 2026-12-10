import { existsSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg } from "../shell.mjs";
import { backdropFilters, createGraph, prepareBackdrop } from "./backdrop.mjs";
import { addCaptions, captionWindows } from "./captions.mjs";
import { chapterPage, infoPage, introPage, outroPage } from "./cardpages.mjs";
import { grabFrame, keyMoment } from "./frames.mjs";
import { chapterLabel, esc } from "./html.mjs";
import { intermediateVideo } from "./media.mjs";
import { sceneCamera } from "./scene.mjs";
import { hash } from "./paint.mjs";

/** The kinds of information card a script can ask for. */
export const INFO_KINDS = ["title", "stat", "bullets", "quote", "compare"];

const INFO_LEAD_MS = 700;
const INFO_TAIL_MS = 600;

const canFloat = (ctx) => ctx.layout.framed && ctx.theme.cards.align !== "center";

function thumbnail(ctx, scene, width) {
  const { atMs, crop } = keyMoment(scene, ctx.viewport);
  return grabFrame(ctx, scene, { atMs, crop, width });
}

/** What the intro shows, from the script's `intro:` block and sensible fallbacks. */
export async function introModel(ctx, scenes) {
  const intro = ctx.script?.intro;
  if (intro === false || !ctx.theme.cards.intro) return null;
  const given = typeof intro === "object" && intro ? intro : {};
  const agenda = given.agenda ?? true;
  const hero = ctx.theme.cards.hero && given.hero !== false && canFloat(ctx);
  const own = Array.isArray(agenda);
  const titles = own ? agenda : agenda ? scenes.map((scene) => scene.title) : [];
  const items = [];
  for (const [index, title] of titles.entries())
    items.push({
      title,
      image: hero && !own && titles.length <= 5 ? await thumbnail(ctx, scenes[index], 320) : null,
    });
  return {
    kind: "intro",
    kicker: given.kicker ? esc(given.kicker) : null,
    title: given.title ?? ctx.title ?? scenes[0]?.title,
    subtitle: given.subtitle ?? ctx.subtitle,
    items,
    hero,
    durationMs: given.durationMs ?? ctx.theme.cards.introMs,
  };
}

/** What the card before a scene shows, or null when the scene or the theme wants none. */
export function chapterModel(ctx, scene, number, total) {
  if (scene.card === false || !ctx.theme.cards.chapter) return null;
  const floats = ctx.theme.cards.preview && canFloat(ctx);
  return {
    kind: "chapter",
    number,
    total,
    title: scene.title,
    subtitle: scene.cardSubtitle ?? null,
    floats,
    durationMs:
      (ctx.theme.cards.chapterMs ?? ctx.config.pacing?.cardMs ?? 2600) +
      (floats ? ctx.theme.cards.landMs : 0),
  };
}

/** What the outro shows, from the script's `outro:` block and sensible fallbacks. */
export async function outroModel(ctx, scenes) {
  const outro = ctx.script?.outro;
  if (outro === false || !ctx.theme.cards.outro) return null;
  const given = typeof outro === "object" && outro ? outro : {};
  const items = given.items ?? true;
  const model = {
    kind: "outro",
    kicker: given.kicker ? esc(given.kicker) : null,
    title: given.title ?? "Recap",
    subtitle: given.subtitle ?? null,
    closing: given.closing ?? null,
    items: Array.isArray(items) ? items : items ? scenes.map((scene) => scene.title) : [],
    durationMs: given.durationMs ?? ctx.theme.cards.outroMs,
  };
  if (items === true && ctx.theme.cards.bento && scenes.length <= 8) {
    model.tiles = [];
    for (const scene of scenes) {
      const written = ctx.script?.scenes?.find((s) => s.id === scene.id);
      model.tiles.push({
        title: scene.title,
        line: written?.summary ?? scene.cardSubtitle ?? keyMoment(scene, ctx.viewport).label,
        image: await thumbnail(ctx, scene, scenes.length > 5 ? 760 : 1100),
      });
    }
  }
  return model;
}

const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);

function splitArrow(stat) {
  const parts = String(stat.value ?? "").split(/\s*(?:→|->)\s*/);
  return parts.length === 2 && stat.from == null
    ? { ...stat, from: parts[0], value: parts[1] }
    : stat;
}

const side = (value) =>
  typeof value === "string"
    ? { title: value }
    : { ...value, items: asList(value?.items) };

/** An information card as the pages draw it, from a scene of the script or a `card` event of a take. */
export function infoModel(source) {
  const kind = source.kind ?? "title";
  if (!INFO_KINDS.includes(kind))
    throw new Error(`Unknown card kind "${kind}". Available: ${INFO_KINDS.join(", ")}.`);
  const model = {
    kind,
    kicker: source.kicker ?? null,
    title: source.title ?? null,
    subtitle: source.subtitle ?? null,
  };
  if (kind === "stat")
    model.stats = asList(source.stats ?? (source.value != null ? source : null))
      .map((stat) => (typeof stat === "object" ? stat : { value: String(stat) }))
      .map(splitArrow);
  if (kind === "bullets")
    model.bullets = asList(source.bullets ?? source.items).map((bullet) =>
      typeof bullet === "object" ? bullet : { text: String(bullet) },
    );
  if (kind === "quote")
    Object.assign(model, {
      quote: String(source.quote ?? source.text ?? ""),
      by: source.by ?? null,
      role: source.role ?? null,
    });
  if (kind === "compare")
    Object.assign(model, { before: side(source.before), after: side(source.after) });
  return model;
}

/** The timing of a scene that is only a card: its narrated beats in a row, or a fixed length without any. */
export function infoScene(ctx, written, voice) {
  const pacing = ctx.config.pacing ?? {};
  const model = infoModel({ ...written, title: written.heading });
  const beats = [];
  let offset = INFO_LEAD_MS;
  for (const beat of written.beats ?? []) {
    const clip = beat.say ? (voice?.byBeat.get(beat.id) ?? null) : null;
    const audio = clip && existsSync(clip.file) ? clip : null;
    const durationMs =
      Math.max(audio?.durationMs ?? 0, pacing.minBeatMs ?? 1200) +
      (pacing.beatPadMs ?? 450) +
      (beat.holdMs ?? 0);
    beats.push({
      id: beat.id,
      offsetMs: offset,
      durationMs,
      text: beat.say,
      audio: audio?.file ?? null,
      audioMs: audio?.durationMs ?? 0,
    });
    offset += durationMs;
  }
  const fixed = written.durationMs ?? ctx.theme.cards.infoMs;
  const parts = model.kind === "bullets" ? model.bullets.length : model.kind === "compare" ? 2 : 0;
  return {
    id: written.id,
    title: written.title ?? written.id,
    info: model,
    items: [],
    events: [],
    beats,
    cues: beats.length > 1 && beats.length === parts ? beats.map((beat) => beat.offsetMs - 120) : null,
    durationMs: beats.length ? Math.max(offset + INFO_TAIL_MS, written.durationMs ?? 0) : fixed,
  };
}

/** The page of a card clip, once its length and what it flows into are known. */
export async function cardPage(ctx, clip) {
  const { theme, layout, fps } = ctx;
  const durationMs = (clip.frames * 1000) / fps;
  const model = { ...clip.model };

  if (clip.preview) {
    const { scene, number, total } = clip.preview;
    model.preview = {
      ...clip.preview,
      image: await grabFrame(ctx, scene, {
        filter: `setpts=PTS-STARTPTS,fps=${fps},${sceneCamera(ctx, scene).filter},setsar=1`,
      }),
      bar: {
        ...clip.preview.bar,
        label: theme.chip.show ? chapterLabel(number, total, scene.title) : "",
      },
      landMs: theme.cards.landMs,
    };
  }
  if (clip.kind === "intro") return introPage(theme, layout, model, durationMs);
  if (clip.kind === "chapter") return chapterPage(theme, layout, model, durationMs);
  if (clip.kind === "outro") return outroPage(theme, layout, model);
  const headMs = (clip.headFrames * 1000) / fps;
  return infoPage(theme, layout, clip.scene.info, {
    startMs: headMs * 0.6,
    cues: clip.scene.cues?.map((cue) => headMs + cue),
  });
}

/** Renders a card page over the theme's background to a clip of exactly `frames` frames, with subtitles if it is narrated. */
export async function composeCard(ctx, html, frames, narrated = null) {
  const { theme, painter, fps, output } = ctx;
  const windows =
    narrated && theme.captions
      ? captionWindows(narrated.scene, narrated.scene.durationMs)
      : [];
  const key = hash("card", html, theme.background, theme.light, output, fps, frames, windows, theme.captionStyle, narrated?.headMs);
  const file = join(painter.cacheDir, `card-${key}.mp4`);
  if (existsSync(file)) return file;

  const dir = mkdtempSync(join(painter.cacheDir, "card-frames-"));
  try {
    await painter.sequence(html, dir, fps, { frames });
    const backdrop = theme.cards.background
      ? await prepareBackdrop(painter, theme, output, theme.cards.background)
      : ctx.backdrop;
    const graph = createGraph(fps);
    const bg = backdropFilters(graph, backdrop, fps);
    const text = graph.input(
      "-framerate",
      String(fps),
      "-i",
      join(dir, "%05d.png"),
    );
    graph.filter(`[${bg}][${text}:v]overlay=0:0:eof_action=repeat[v0]`);
    let label = "v0";
    let count = 0;
    await addCaptions(ctx, graph, windows, narrated?.headMs ?? 0, (name, position) => {
      count += 1;
      graph.filter(`[${label}][${name}]overlay=${position}:eof_action=pass[v${count}]`);
      label = `v${count}`;
    });
    const temp = `${file}.tmp.mp4`;
    await ffmpeg([
      "-y",
      ...graph.args(),
      "-map",
      `[${label}]`,
      ...intermediateVideo(fps, frames),
      temp,
    ]);
    renameSync(temp, file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return file;
}
