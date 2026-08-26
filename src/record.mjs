import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  launchBrowser,
  saveStorageState,
  waitForApp,
  startPvmRecording,
} from "./browser.mjs";
import { runActions } from "./actions.mjs";
import {
  startScreenRecording,
  viewportRect,
  segmentPath,
  parkRealPointer,
  keepDisplayAwake,
} from "./capture.mjs";
import { buildVoiceTrack } from "./tts.mjs";
import { collectNarration, selectScenes } from "./scenes.mjs";
import { sleep } from "./shell.mjs";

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

export async function record(
  config,
  script,
  { scenes: filter, strict = false, dryRun = false, allowTtsGaps = false } = {},
) {
  const scenes = selectScenes(script, filter);
  if (dryRun)
    console.log(
      "🧪 dry run — the script is walked at real speed, but nothing is captured.\n",
    );
  const voice = await buildVoiceTrack(config, collectNarration(script), {
    // A dry run is for calibrating selectors, so it must not be blocked by a missing take.
    allowTtsGaps: allowTtsGaps || dryRun,
    onProgress: ({ index, total, cached, text }) =>
      console.log(
        `  voice ${index}/${total} ${cached ? "(cached)" : "→"} ${text.slice(0, 70)}`,
      ),
  });
  console.log(`\n🎙  voice provider: ${voice.provider}\n`);

  mkdirSync(config.paths.segments, { recursive: true });
  const { browser, context, page, statePath } = await launchBrowser(config, {
    capture: config.capture.mode,
  });
  const ctx = { page, context, config, strict };
  const awake = dryRun ? { release() {} } : keepDisplayAwake();
  const timeline = readTimeline(config);
  timeline.viewport = config.browser.viewport;
  timeline.title = script.title;
  timeline.subtitle = script.subtitle;

  try {
    await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    if (await needsLogin(page)) {
      throw new Error(
        "Not logged in. Run `pnpm run auth` once to capture the AOL session, then record again.",
      );
    }
    await startPvmRecording(page);

    for (const scene of scenes) {
      console.log(`\n🎬 ${scene.id} — ${scene.title}`);
      await page.evaluate(() => window.__demo?.reset()).catch(() => {});
      await runActions(ctx, scene.setup);
      await waitForApp(page);

      // Park the pointer off the chrome, otherwise a hover tooltip left over from wherever the real
      // mouse happens to sit stays pinned on screen for the whole scene.
      await parkRealPointer(page);
      // afas-tooltip also opens on focus, and the app focuses the menu button on load.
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
      await sleep(400);

      const rect = await viewportRect(page);
      const outFile = segmentPath(config, scene.id);
      const recorder = dryRun
        ? { stop: async () => {} }
        : await startScreenRecording(config, rect, outFile);
      const beats = [];
      const t0 = Date.now();

      if (scene.card !== false) {
        await page.evaluate(
          ([t, s]) => window.__demo?.card(t, s),
          [scene.title, scene.cardSubtitle ?? script.subtitle ?? ""],
        );
        await sleep(config.pacing.cardMs);
        await page.evaluate(() => window.__demo?.hideCard());
        await sleep(450);
      }
      await page.evaluate((t) => window.__demo?.chapter(t), scene.title);

      for (const beat of scene.beats) {
        // By id first: two beats can carry the same line, and the text-keyed map collapses those.
        const audio = beat.say
          ? (voice.byBeat.get(beat.id) ?? voice.byText.get(beat.say))
          : null;
        const offsetMs = Date.now() - t0;
        // A highlight stays up for the rest of its beat; only the next beat retires it.
        await page
          .evaluate(() => window.__demo?.clearHighlight())
          .catch(() => {});
        if (beat.say)
          await page.evaluate((t) => window.__demo?.caption(t), beat.say);

        const actions = runActions(ctx, beat.do);
        const minimum = Math.max(
          audio?.durationMs ?? 0,
          config.pacing.minBeatMs,
        );
        await Promise.all([actions, sleep(minimum)]);
        await sleep(config.pacing.beatPadMs + beat.holdMs);

        const durationMs = Date.now() - t0 - offsetMs;
        beats.push({
          id: beat.id,
          offsetMs,
          durationMs,
          text: beat.say,
          audio: audio?.file ?? null,
          audioMs: audio?.durationMs ?? 0,
        });
        console.log(
          `   • ${beat.id} ${String(Math.round(durationMs / 100) / 10).padStart(5)}s  ${beat.say.slice(0, 62)}`,
        );
        if (beat.say) await page.evaluate(() => window.__demo?.caption(""));
      }

      await sleep(config.pacing.sceneGapMs);
      await page.evaluate(() => window.__demo?.reset()).catch(() => {});
      await recorder.stop();
      // Off camera: undo anything the scene left behind in the environment, so the next run of
      // this scene starts from the same state.
      await runActions(ctx, scene.teardown);
      if (dryRun) continue;
      timeline.scenes[scene.id] = {
        title: scene.title,
        items: scene.items,
        file: outFile,
        beats,
        recordedAt: new Date().toISOString(),
      };
      writeTimeline(config, timeline);
    }

    await saveStorageState(context, statePath).catch(() => {});
  } finally {
    awake.release();
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  if (!dryRun) writeTimeline(config, timeline);
  return timeline;
}

/** True when any open tab has a booted Profit Web app, i.e. we are past the AOL login. */
async function appIsLoaded(context) {
  for (const page of context.pages()) {
    if (page.isClosed()) continue;
    const loaded = await page
      .evaluate(() => !!window.afasApp)
      .catch(() => false);
    if (loaded) return true;
  }
  return false;
}

async function needsLogin(page) {
  if (await appIsLoaded(page.context())) return false;
  if (/login|sts|oauth2|identity/i.test(page.url())) return true;
  return page
    .locator("input[type=password], .aol-login, [data-testid=login-tile]")
    .first()
    .isVisible({ timeout: 1500 })
    .catch(() => false);
}

/**
 * Interactive one-off: opens the app so a human can log in, then stores the session.
 * Polls from Node instead of using waitForFunction, because the AOL login redirects cross-origin
 * and any in-page wait would be destroyed along with the execution context.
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
    if (await appIsLoaded(context)) {
      await sleep(1500); // let the app finish writing its session storage
      await finish("app booted");
      return;
    }
    await sleep(1000);
  }

  await finish("timed out — session may be incomplete");
}
