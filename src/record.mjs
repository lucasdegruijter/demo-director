import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  launchBrowser,
  saveStorageState,
  waitForApp,
  startAppDiagnostics,
} from "./browser.mjs";
import { runActions } from "./actions.mjs";
import {
  startCapture,
  segmentPath,
  parkRealPointer,
  keepDisplayAwake,
} from "./capture.mjs";
import { buildVoiceTrack } from "./tts.mjs";
import { collectNarration, isCardScene, selectScenes } from "./scenes.mjs";
import { resolveAdapter, adapterFor } from "./adapters/index.mjs";
import { createReport } from "./report.mjs";
import { shootBeat, writeStoryboard } from "./storyboard.mjs";
import { sleep } from "./shell.mjs";

const TIMELINE_VERSION = 2;

const timelineFile = (config) => join(config.paths.out, "timeline.json");

export function readTimeline(config) {
  const file = timelineFile(config);
  return existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { scenes: {} };
}

function writeTimeline(config, timeline) {
  mkdirSync(config.paths.out, { recursive: true });
  writeFileSync(timelineFile(config), JSON.stringify(timeline, null, 2));
}

function retireLegacyTakes(config, timeline) {
  if (timeline.version === TIMELINE_VERSION) return timeline;
  const old = Object.keys(timeline.scenes ?? {});
  if (old.length) {
    const backup = join(config.paths.out, "timeline.v1.json");
    copyFileSync(timelineFile(config), backup);
    console.warn(
      `⚠️  ${old.length} earlier take(s) were recorded with the cards and captions in the picture ` +
        `and cannot be mixed with new ones: ${old.join(", ")}.
` +
        `   They are dropped from the timeline (kept in ${backup}); record those scenes again.
`,
    );
  }
  return { version: TIMELINE_VERSION, scenes: {} };
}

const round = (value) =>
  typeof value === "number" ? Math.round(value * 10) / 10 : value;

function compactEventData(data) {
  const out = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    out[key] = key.toLowerCase().endsWith("rect")
      ? {
          x: round(value.x),
          y: round(value.y),
          w: round(value.w),
          h: round(value.h),
        }
      : round(value);
  }
  return out;
}

export async function record(
  config,
  script,
  {
    scenes: filter,
    strict = false,
    dryRun = false,
    fast = false,
    headed = false,
    storyboard = false,
    reportName,
    allowTtsGaps = false,
  } = {},
) {
  const scenes = selectScenes(script, filter).filter((scene) => !isCardScene(scene));
  if (dryRun)
    console.log(
      fast
        ? "⚡ fast dry run — every action runs, the pacing and the voice do not. Nothing is captured.\n"
        : "🧪 dry run — the script is walked at real speed, but nothing is captured.\n",
    );
  // A fast run paces nothing by the narration, so it needs no voice and no API key.
  const voice = fast
    ? { byBeat: new Map(), byText: new Map() }
    : await buildVoiceTrack(config, collectNarration(script), {
        // A dry run is for calibrating selectors, so it must not be blocked by a missing take.
        allowTtsGaps: allowTtsGaps || dryRun,
        onProgress: ({ index, total, cached, text }) =>
          console.log(
            `  voice ${index}/${total} ${cached ? "(cached)" : "→"} ${text.slice(0, 70)}`,
          ),
      });
  if (!fast) console.log(`\n🎙  voice provider: ${voice.provider}\n`);
  const pace = (ms) => (fast ? null : sleep(ms));

  if (!dryRun) mkdirSync(config.paths.segments, { recursive: true });
  const { browser, context, page, statePath, shared } = await launchBrowser(
    config,
    dryRun
      ? {
          headless: !headed,
          capture: config.capture.mode === "screen" ? "screen" : "none",
          shared: true,
        }
      : {
          capture: config.capture.mode,
          headless: config.capture.mode === "playwright" && !headed,
        },
  );
  if (shared) console.log("   using the browser kept warm by `pnpm run browser`");
  const adapter = adapterFor(page);
  // Only a dry run keeps a report: a real recording is judged by watching the video.
  const report = dryRun
    ? createReport(config, script, {
        name: reportName ?? (filter ? scenes.map((s) => s.id).join("+") : null),
      })
    : null;
  // A script with no narration anywhere is somebody's deliberate choice; one silent beat in a
  // narrated script is nearly always an oversight, and worth saying so.
  const narrated = script.scenes.some((s) => s.beats.some((b) => b.say));
  // `events` is null outside a take, so setup and dry runs log nothing.
  const take = { t0: 0, events: null, highlighted: false };
  const event = (type, data = {}) => {
    if (!take.events) return;
    if (type === "clearHighlight" && !take.highlighted) return;
    if (type === "highlight" || type === "clearHighlight")
      take.highlighted = type === "highlight";
    take.events.push({
      t: Math.max(0, Date.now() - take.t0),
      type,
      ...compactEventData(data),
    });
  };
  const logPageEvents = async () => {
    if (!take.events) return;
    const noted = await page
      .evaluate(() => window.__demo?.drain?.() ?? [])
      .catch(() => []);
    for (const { at, type, ...data } of noted) {
      if (at < take.t0 || (type !== "scroll" && !take.highlighted)) continue;
      take.events.push({ t: at - take.t0, type, ...compactEventData(data) });
    }
  };
  page.__director.fast = fast;
  const ctx = {
    page,
    context,
    config,
    strict,
    adapter,
    report,
    fast,
    event,
    flush: logPageEvents,
    preview: dryRun,
  };
  const awake = dryRun ? { release() {} } : keepDisplayAwake();
  const timeline = dryRun
    ? { scenes: {} }
    : retireLegacyTakes(config, readTimeline(config));
  timeline.viewport = config.browser.viewport;
  timeline.title = script.title;
  timeline.subtitle = script.subtitle;

  try {
    await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    if (await adapter.needsLogin(page, config)) {
      throw new Error(
        "Not logged in. Run `pnpm run auth` once to capture the session, then record again.",
      );
    }
    await startAppDiagnostics(page);

    for (const scene of scenes) {
      console.log(`\n🎬 ${scene.id} — ${scene.title}`);
      report?.at({ scene: scene.id, beat: null, phase: "setup" });
      await page.evaluate(() => window.__demo?.reset()).catch(() => {});
      await runActions(ctx, scene.setup);
      await waitForApp(page);

      // Park the pointer off the chrome, otherwise a hover tooltip left over from wherever the real
      // mouse happens to sit stays pinned on screen for the whole scene.
      if (!dryRun) await parkRealPointer(page);
      // Tooltips can open on focus as well as hover, and many apps focus something on load.
      await page
        .evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement)
            el = el.shadowRoot.activeElement;
          el?.blur?.();
        })
        .catch(() => {});
      const size = await page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      await page.mouse.move(size.width - 4, size.height - 4);
      page.__demoCursor = { x: size.width - 4, y: size.height - 4 };
      await page
        .evaluate(() => window.__demo?.cursor(0, 0, false))
        .catch(() => {});
      await pace(400);

      const outFile = segmentPath(config, scene.id);
      const recorder = dryRun ? null : await startCapture(config, page, outFile);
      const beats = [];
      const t0 = recorder?.t0 ?? Date.now();
      Object.assign(take, {
        t0,
        events: recorder ? [] : null,
        highlighted: false,
      });
      const url = page.url();
      if (dryRun)
        await page.evaluate((t) => window.__demo?.chapter(t), scene.title);
      if (!scene.beats.length) {
        const message = "scene has no beats, so it would record nothing";
        report?.add({ type: "scene", status: "warn", message });
        console.warn(`   ⚠️ ${message}`);
      }

      for (const beat of scene.beats) {
        report?.at({ beat: beat.id, phase: "beat" });
        // By id first: two beats can carry the same line, and the text-keyed map collapses those.
        const audio = beat.say
          ? (voice.byBeat.get(beat.id) ?? voice.byText.get(beat.say))
          : null;
        const offsetMs = Date.now() - t0;
        // A highlight stays up for the rest of its beat; only the next beat retires it.
        await page
          .evaluate(() => window.__demo?.clearHighlight())
          .catch(() => {});
        event("clearHighlight");
        if (beat.say && dryRun)
          await page.evaluate((t) => window.__demo?.caption(t), beat.say);

        const actions = runActions(ctx, beat.do);
        const minimum = Math.max(
          audio?.durationMs ?? 0,
          config.pacing.minBeatMs,
        );
        await Promise.all([actions, pace(minimum)]);
        await pace(config.pacing.beatPadMs + beat.holdMs);
        await logPageEvents();
        if (storyboard) await shootBeat(page, config, beat.id, { fast });

        const durationMs = Date.now() - t0 - offsetMs;
        beats.push({
          id: beat.id,
          offsetMs,
          durationMs,
          text: beat.say,
          audio: audio?.file ?? null,
          audioMs: audio?.durationMs ?? 0,
        });
        const flaw =
          !beat.say && !beat.do.length
            ? "beat has neither `say` nor `do`"
            : narrated && !beat.say
              ? "beat has no narration"
              : null;
        report?.beat({
          index: beats.length - 1,
          ms: durationMs,
          audioMs: audio?.durationMs ?? 0,
          message: flaw,
          status: flaw ? "warn" : "ok",
        });
        console.log(
          `   • ${beat.id} ${String(Math.round(durationMs / 100) / 10).padStart(5)}s  ${beat.say.slice(0, 62)}`,
        );
        if (beat.say && dryRun)
          await page.evaluate(() => window.__demo?.caption(""));
      }

      await pace(config.pacing.sceneGapMs);
      await logPageEvents();
      await page.evaluate(() => window.__demo?.reset()).catch(() => {});
      event("clearHighlight");
      const events = take.events;
      take.events = null;
      const taken = await recorder?.stop();
      // Off camera: undo anything the scene left behind in the environment, so the next run of
      // this scene starts from the same state.
      report?.at({ beat: null, phase: "teardown" });
      await runActions(ctx, scene.teardown);
      if (dryRun) continue;
      console.log(
        `   ⏱  ${taken.sync.method} sync, ${taken.sync.headMs}ms cut from the head` +
          `${taken.sync.errorMs === undefined ? "" : `, off by at most ~${taken.sync.errorMs}ms`}`,
      );
      timeline.scenes[scene.id] = {
        title: scene.title,
        items: scene.items,
        file: outFile,
        recordedAt: new Date().toISOString(),
        url,
        card: scene.card !== false,
        cardSubtitle: scene.cardSubtitle ?? null,
        captureScale: taken.captureScale,
        sync: taken.sync,
        beats,
        events: events.sort((a, b) => a.t - b.t),
      };
      writeTimeline(config, timeline);
    }

    await saveStorageState(context, statePath).catch(() => {});
  } catch (error) {
    // A run that fell over is the single most useful thing a report can say, so say it.
    report?.write(false, error.message.split("\n")[0]);
    if (storyboard)
      console.log(`\n🖼  storyboard: ${writeStoryboard(config, script)}`);
    throw error;
  } finally {
    awake.release();
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  if (!dryRun) writeTimeline(config, timeline);
  if (report) timeline.dryRun = report.write(true);
  if (storyboard) timeline.storyboard = writeStoryboard(config, script);
  return timeline;
}

/**
 * Interactive one-off: opens the app so a human can log in, then stores the session.
 * Polls from Node instead of using waitForFunction, because a login that redirects cross-origin
 * destroys the execution context and any in-page wait along with it.
 */
export async function auth(config, { timeoutMinutes = 10 } = {}) {
  const { browser, context, page, statePath } = await launchBrowser(config, {
    capture: "none",
    useStorageState: false,
  });

  await page
    .goto(config.target.startUrl, { waitUntil: "domcontentloaded" })
    .catch((error) =>
      console.warn(`   navigation warning: ${error.message.split("\n")[0]}`),
    );

  console.log(
    `\n👤 Log in in the opened browser (use the '${config.browser.loginTile}' tile).\n` +
      `   Waiting up to ${timeoutMinutes} minutes. The session is saved automatically once the app has booted.\n` +
      "   Press Ctrl+C to save whatever session exists right now and stop.\n",
  );

  let finished = false;
  const finish = async (reason) => {
    if (finished) return;
    finished = true;
    await saveStorageState(context, statePath).catch(() => {});
    console.log(`\n✅ session saved to ${statePath} (${reason})`);
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  };
  process.once("SIGINT", () =>
    finish("interrupted").then(() => process.exit(0)),
  );

  const deadline = Date.now() + timeoutMinutes * 60 * 1000;
  while (Date.now() < deadline) {
    if (!context.pages().length) {
      console.log(
        "\n⚠️  browser was closed before the app booted — nothing saved.",
      );
      await browser.close().catch(() => {});
      return;
    }
    if (await (await resolveAdapter(config)).isSignedIn(context, config)) {
      await sleep(1500); // let the app finish writing its session storage
      await finish("app booted");
      return;
    }
    await sleep(1000);
  }

  await finish("timed out — session may be incomplete");
}
