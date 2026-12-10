import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const STALE_MS = 3 * 24 * 3600 * 1000;
// Screenshots queue up inside one browser, so a sequence is spread over a few of them.
const WORKERS = Math.min(6, Math.max(2, Math.floor(availableParallelism() / 2)));

/** Drops cached clips this render did not use and that are a few days old. */
export function pruneCache(cacheDir, used) {
  const keep = new Set(used);
  for (const name of readdirSync(cacheDir)) {
    const file = join(cacheDir, name);
    if (keep.has(file) || !/^((scene|card)-.*\.mp4|frame-.*\.jpg|seq-.*)$/.test(name))
      continue;
    if (Date.now() - statSync(file).mtimeMs > STALE_MS)
      rmSync(file, { recursive: true, force: true });
  }
}

/** A short cache key for whatever went into a picture or clip. */
export const hash = (...parts) =>
  createHash("sha1")
    .update(parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join("\n"))
    .digest("hex")
    .slice(0, 16);

/** Turns HTML into cached pictures, starting a headless browser only on a cache miss. */
export function createPainter(cacheDir, output) {
  mkdirSync(cacheDir, { recursive: true });
  const browsers = [];
  const contexts = [];

  async function open(size, worker = 0) {
    contexts[worker] ??= chromium.launch({ headless: true }).then((launched) => {
      browsers.push(launched);
      return launched.newContext({ deviceScaleFactor: 1 });
    });
    const page = await (await contexts[worker]).newPage();
    await page.setViewportSize({
      width: size?.width ?? output.width,
      height: size?.height ?? output.height,
    });
    return page;
  }

  async function load(page, html) {
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
  }

  return {
    cacheDir,
    used: new Set(),

    /** A PNG of the page, or of `clip` within it. Transparent wherever the page is. */
    async still(html, { clip, size, opaque = false } = {}) {
      const file = join(cacheDir, `still-${hash(html, clip, size ?? output, opaque)}.png`);
      if (existsSync(file)) return file;
      const page = await open(size);
      try {
        await load(page, html);
        const temp = `${file}.tmp.png`;
        await page.screenshot({ path: temp, clip, omitBackground: !opaque });
        renameSync(temp, file);
      } finally {
        await page.close();
      }
      return file;
    },

    /** What `expression` evaluates to in the page, for measuring a layout. */
    async measure(html, expression) {
      const file = join(cacheDir, `measure-${hash(html, expression, output)}.json`);
      if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
      const page = await open();
      try {
        await load(page, html);
        const result = await page.evaluate(expression);
        writeFileSync(file, JSON.stringify(result));
        return result;
      } finally {
        await page.close();
      }
    },

    /** Steps the page's animations at the video frame rate, one PNG per frame, until they end or `frames` is reached. */
    async sequence(html, dir, fps, { frames = Infinity, clip } = {}) {
      mkdirSync(dir, { recursive: true });
      const pages = await Promise.all(
        Array.from({ length: WORKERS }, async (_, worker) => {
          const page = await open(null, worker);
          await load(page, html);
          await page.evaluate(() =>
            Promise.all([...document.images].map((img) => img.decode().catch(() => {}))),
          );
          return page;
        }),
      );
      try {
        const endMs = await pages[0].evaluate(() =>
          Math.max(
            window.__endMs ?? 0,
            ...document.getAnimations().map((a) => a.effect.getComputedTiming().endTime),
          ),
        );
        const count = Math.min(frames, Math.ceil((endMs / 1000) * fps) + 1);
        let next = 0;
        await Promise.all(
          pages.map(async (page) => {
            await page.evaluate(() => {
              for (const animation of document.getAnimations()) animation.pause();
            });
            while (next < count) {
              const frame = next++;
              await page.evaluate((ms) => {
                for (const animation of document.getAnimations())
                  animation.currentTime = ms;
                window.__tick?.(ms);
              }, Math.min(endMs, (frame * 1000) / fps));
              await page.screenshot({
                path: join(dir, `${String(frame).padStart(5, "0")}.png`),
                omitBackground: true,
                clip,
              });
            }
          }),
        );
        return count;
      } finally {
        await Promise.all(pages.map((page) => page.close()));
      }
    },

    /** A cached folder of frames for a page whose animations are stepped; returns its `%05d.png` pattern. */
    async clip(html, fps, options = {}) {
      const dir = join(cacheDir, `seq-${hash(html, fps, options, output)}`);
      if (!existsSync(dir)) {
        const temp = mkdtempSync(join(cacheDir, "seqtmp-"));
        await this.sequence(html, temp, fps, options);
        renameSync(temp, dir);
      }
      this.used.add(dir);
      return join(dir, "%05d.png");
    },

    async close() {
      await Promise.all(browsers.splice(0).map((browser) => browser.close()));
      contexts.length = 0;
    },
  };
}
