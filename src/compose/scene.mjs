import { existsSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg } from "../shell.mjs";
import { backdropFilters, createGraph } from "./backdrop.mjs";
import { cameraFilter, cameraPath, cameraShift } from "./camera.mjs";
import { addCaptions, captionWindows, still, timed } from "./captions.mjs";
import { infoPage } from "./cardpages.mjs";
import { infoModel } from "./cards.mjs";
import { chrome, contentMask, windowSweep } from "./html.mjs";
import { intermediateVideo, seconds } from "./media.mjs";
import { hash } from "./paint.mjs";

/** What the pill in the title bar says for a scene. */
export function windowTitle(ctx, scene) {
  const wanted = ctx.theme.frame.title;
  if (wanted === "none" || wanted === false) return {};
  if (wanted === "scene") return { pill: scene.title };
  if (wanted === "demo") return { pill: ctx.title };
  if (wanted !== "host") return { pill: wanted };
  try {
    const url = new URL(scene.url ?? ctx.config.target.baseUrl);
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      return { pill: ctx.title ?? url.host };
    return { pill: url.host, secure: url.protocol === "https:" };
  } catch {
    return { pill: ctx.title };
  }
}

function sharpZoom(zoom, scene, content) {
  if (!scene.width) return zoom;
  const sharpest = Math.max(1, (zoom.maxUpscale * scene.width) / content.w);
  return {
    ...zoom,
    maxScale: Math.min(zoom.maxScale, sharpest),
    pointScale: Math.min(zoom.pointScale, sharpest),
  };
}

/** What the chapter label says and from when, in ms from the first frame of the segment. */
export function chipWindows(scene) {
  const changes = scene.events.filter((event) => event.type === "chapter");
  return [{ t: 0, text: scene.title }, ...changes].map((change, index, all) => ({
    text: change.text || scene.title,
    startMs: change.t,
    endMs: all[index + 1]?.t ?? null,
  }));
}

function cardWindows(scene) {
  const events = scene.events.filter((e) => e.type === "card" || e.type === "hideCard");
  return events
    .map((event, index) => ({
      model: event.type === "card" ? infoModel(event) : null,
      startMs: event.t,
      endMs: Math.min(events[index + 1]?.t ?? Infinity, scene.durationMs),
    }))
    .filter((window) => window.model && window.endMs - window.startMs > 400);
}

/** The camera of a scene: its path, and the filter that plays it at the size of the window. */
export function sceneCamera(ctx, scene) {
  const { theme, layout, fps, viewport } = ctx;
  const path = cameraPath(
    scene,
    viewport,
    sharpZoom(theme.zoom, scene, layout.content),
    scene.durationMs,
  );
  return {
    path,
    filter: cameraFilter(path, viewport, layout.content, fps, scene.width),
  };
}

/** Composes one scene: the recorded page under the camera, framed, with its subtitles. */
export async function composeScene(ctx, scene, slot) {
  const { theme, layout, painter, fps, viewport } = ctx;
  const { content, captions: zone } = layout;
  const headMs = (slot.headFrames * 1000) / fps;

  const { path, filter: camera } = sceneCamera(ctx, scene);
  const windows = theme.captions
    ? captionWindows(scene, scene.durationMs)
    : [];
  const chips = theme.chip.show ? chipWindows(scene) : [];
  const bar = { ...windowTitle(ctx, scene), number: slot.number, total: slot.total };
  const chromeHtml = chrome(theme, layout, { ...bar, part: "window" });
  const shift = cameraShift(path, viewport, theme.light.parallaxPx, headMs / 1000);
  const sweep = theme.light.sweep && layout.framed;
  const cards = cardWindows(scene);

  const source = statSync(scene.file);
  const key = hash(
    "scene",
    scene.file,
    source.size,
    source.mtimeMs,
    camera,
    windows,
    chips,
    chromeHtml,
    cards,
    theme,
    layout,
    slot,
    fps,
  );
  const file = join(painter.cacheDir, `scene-${key}.mp4`);
  if (existsSync(file)) return file;

  const graph = createGraph(fps);
  const video = graph.input("-i", scene.file);
  let bg = backdropFilters(graph, ctx.backdrop, fps, shift);
  if (cards.length) {
    graph.filter(`[${bg}]split=${cards.length + 1}[bgmain]${cards.map((_, i) => `[bgc${i}]`).join("")}`);
    bg = "bgmain";
  }

  graph.filter(
    `[${video}:v]setpts=PTS-STARTPTS,fps=${fps},${camera},setsar=1,format=yuv420p,` +
      `tpad=start_mode=clone:start_duration=${seconds(headMs)}:stop_mode=clone:stop=-1[cam]`,
  );

  let picture = "cam";
  if (layout.radius > 0) {
    const mask = graph.image(
      await painter.still(contentMask(theme, layout), {
        clip: { x: 0, y: 0, width: content.w, height: content.h },
      }),
    );
    graph.filter(
      `[${mask}:v]format=rgba,alphaextract,loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB)[mask]`,
    );
    graph.filter(`[cam][mask]alphamerge[rounded]`);
    picture = "rounded";
  }
  const place = `overlay=${content.x}:${content.y}`;
  if (layout.framed) {
    const chromeInput = graph.image(await painter.still(chromeHtml));
    graph.filter(
      `[${bg}][${chromeInput}:v]overlay=0:0[stage];[stage][${picture}]${place}[v0]`,
    );
  } else {
    graph.filter(`[${bg}][${picture}]${place}[v0]`);
  }

  let label = "v0";
  let count = 0;
  const overlay = (name, position) => {
    count += 1;
    graph.filter(`[${label}][${name}]overlay=${position}:eof_action=pass[v${count}]`);
    label = `v${count}`;
  };

  // Without a window the chapter label sits on top of the page, so it is drawn after it.
  const strip = layout.framed
    ? { x: layout.window.x, y: layout.window.y, width: layout.window.w, height: layout.barHeight }
    : { x: 0, y: 0, width: layout.width, height: layout.height };
  if (sweep) {
    const win = layout.window;
    const frames = await painter.clip(windowSweep(theme, layout), fps, {
      clip: { x: 0, y: 0, width: win.w + 4, height: win.h + 4 },
    });
    const input = graph.input("-framerate", String(fps), "-i", frames);
    graph.filter(`[${input}:v]setpts=PTS+${seconds(headMs)}/TB[sweep]`);
    overlay("sweep", `x=${win.x - 2}:y=${win.y - 2}`);
  }

  for (const [index, chip] of chips.entries()) {
    if (!strip.height) break;
    const image = await painter.still(
      chrome(theme, layout, { ...bar, chapter: chip.text, part: "label" }),
      { clip: strip },
    );
    timed(graph, fps, still(graph.image(image), fps), `chip${index}`, {
      start: index ? (headMs + chip.startMs) / 1000 : 0,
      end: chip.endMs === null ? null : (headMs + chip.endMs) / 1000,
      fadeIn: index > 0,
    });
    overlay(`chip${index}`, `x=${strip.x}:y=${strip.y}`);
  }

  for (const [index, card] of cards.entries()) {
    const start = (headMs + card.startMs) / 1000;
    const end = (headMs + card.endMs) / 1000;
    const frames = await painter.clip(
      infoPage(theme, layout, card.model, { startMs: 120 }),
      fps,
      { frames: Math.ceil((end - start) * fps) },
    );
    const input = graph.input("-framerate", String(fps), "-i", frames);
    graph.filter(`[${input}:v]setpts=PTS+${start.toFixed(4)}/TB[cardtext${index}]`);
    graph.filter(
      `[bgc${index}][cardtext${index}]overlay=0:0:eof_action=repeat,format=yuva420p,` +
        `fade=t=in:st=${start.toFixed(4)}:d=0.3:alpha=1,fade=t=out:st=${(end - 0.3).toFixed(4)}:d=0.3:alpha=1[card${index}]`,
    );
    overlay(`card${index}`, `0:0:enable='between(t,${start.toFixed(4)},${end.toFixed(4)})'`);
  }

  await addCaptions(ctx, graph, windows, headMs, overlay);

  const temp = `${file}.tmp.mp4`;
  await ffmpeg([
    "-y",
    ...graph.args(),
    "-map",
    `[${label}]`,
    ...intermediateVideo(fps, slot.frames),
    temp,
  ]);
  renameSync(temp, file);
  return file;
}
