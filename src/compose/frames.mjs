import { existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg } from "../shell.mjs";
import { seconds } from "./media.mjs";
import { hash } from "./paint.mjs";

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** One frame of a scene's recording as a data URI: at `atMs`, cut to `crop` (page pixels), `width` wide; or its first frame through `filter`. */
export async function grabFrame(ctx, scene, { atMs = 0, crop = null, width, height = null, filter = null }) {
  const source = statSync(scene.file);
  const key = hash("frame", scene.file, source.size, source.mtimeMs, atMs, crop, width, height, filter);
  const type = filter ? "png" : "jpg";
  const file = join(ctx.painter.cacheDir, `frame-${key}.${type}`);
  if (!existsSync(file)) {
    const k = scene.width / ctx.viewport.width;
    const steps = [];
    if (crop)
      steps.push(
        `crop=${even(crop.w * k)}:${even(crop.h * k)}:${Math.round(crop.x * k)}:${Math.round(crop.y * k)}`,
      );
    steps.push(filter ?? `scale=${width}:${height ?? -2}:flags=lanczos`);
    const temp = `${file}.tmp.${type}`;
    await ffmpeg([
      "-y",
      "-ss",
      seconds(Math.max(0, atMs)),
      "-i",
      scene.file,
      "-frames:v",
      "1",
      "-vf",
      steps.join(","),
      "-q:v",
      "2",
      temp,
    ]);
    renameSync(temp, file);
  }
  ctx.painter.used.add(file);
  return `data:image/${filter ? "png" : "jpeg"};base64,${readFileSync(file).toString("base64")}`;
}

/** The moment and the part of the page that best stand for a scene: its longest highlight, or the middle of it. */
export function keyMoment(scene, viewport) {
  const events = scene.events ?? [];
  let best = null;
  events.forEach((event, index) => {
    if (event.type !== "highlight" || !event.rect || event.moved) return;
    const over = events
      .slice(index + 1)
      .find((e) => e.type === "clearHighlight" || (e.type === "highlight" && !e.moved));
    const length = (over?.t ?? scene.durationMs) - event.t;
    if (!best || length > best.length) best = { event, length };
  });
  if (!best) return { atMs: scene.durationMs * 0.5, crop: null, label: null };

  const { rect, labelRect } = best.event;
  const left = Math.min(rect.x, labelRect?.x ?? rect.x);
  const top = Math.min(rect.y, labelRect?.y ?? rect.y);
  const right = Math.max(rect.x + rect.w, labelRect ? labelRect.x + labelRect.w : 0);
  const bottom = Math.max(rect.y + rect.h, labelRect ? labelRect.y + labelRect.h : 0);
  const aspect = 1.6;
  let w = Math.max(right - left + 160, (bottom - top + 160) * aspect, viewport.width * 0.42);
  w = Math.min(w, viewport.width, viewport.height * aspect);
  const h = w / aspect;
  const x = Math.min(Math.max(0, (left + right) / 2 - w / 2), viewport.width - w);
  const y = Math.min(Math.max(0, (top + bottom) / 2 - h / 2), viewport.height - h);
  return {
    atMs: Math.min(best.event.t + Math.min(900, best.length * 0.6), scene.durationMs - 100),
    crop: { x, y, w, h },
    label: best.event.label ?? null,
  };
}
