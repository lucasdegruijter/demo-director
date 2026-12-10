import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import { overlaySource } from "./overlay.mjs";
import { screencastScale } from "./capture.mjs";
import { adapterFor, configFor, resolveAdapter } from "./adapters/index.mjs";

const CHROME_HEIGHT_GUESS = 88;

function launchOptions(config, { headless, capture }) {
  const { viewport, windowPosition, maximize } = config.browser;
  return {
    headless,
    args: [
      // A fixed window size larger than the screen hangs off the edge and gets cropped by the desktop.
      ...(maximize && !headless
        ? ["--start-maximized"]
        : [
            `--window-position=${windowPosition.x},${windowPosition.y}`,
            `--window-size=${viewport.width},${viewport.height + CHROME_HEIGHT_GUESS}`,
          ]),
      // A headless browser draws one pixel per CSS pixel unless it is told its screen is denser.
      ...(headless && capture === "playwright"
        ? [`--force-device-scale-factor=${screencastScale(config)}`]
        : []),
      "--hide-crash-restore-bubble",
      "--disable-infobars",
      // LocalNetworkAccessChecks blocks a hosted app's websocket once an adapter has swapped in
      // a bundle served from localhost, which leaves the app waiting for its connection.
      "--disable-features=Translate,AutofillServerCommunication,LocalNetworkAccessChecks,PrivateNetworkAccessChecks",
      "--disable-blink-features=AutomationControlled",
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  };
}

async function overlayTheme(config) {
  const theme = await import("./compose/theme.mjs")
    .then((m) => m.resolveTheme(config))
    .catch(() => config.theme ?? {});
  const accent = theme.accent ?? "#0a84ff";
  return {
    accent,
    accent2: theme.accent2 ?? accent,
    font: theme.font ?? "-apple-system, 'Segoe UI', Roboto, sans-serif",
    cardBackground:
      theme.cardBackground ?? theme.cards?.background ?? "#101011",
    captions: theme.captions !== false,
  };
}

const sharedBrowserFile = (config) =>
  join(config.paths.state, `browser.${config.demo.id}.json`);

/** Keeps one browser running for dry runs to connect to. Resolves when it is stopped. */
export async function serveBrowser(config, { headless = false } = {}) {
  const server = await chromium.launchServer(
    launchOptions(config, { headless }),
  );
  const file = sharedBrowserFile(config);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify(
      {
        wsEndpoint: server.wsEndpoint(),
        pid: process.pid,
        headless,
        startedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(
    `🌐 ${headless ? "headless" : "headed"} browser ready for dry runs of '${config.demo.id}' — ${file}\n` +
      "   Press Ctrl+C to stop it.",
  );
  await new Promise((resolve) => {
    server.on("close", resolve);
    for (const signal of ["SIGINT", "SIGTERM"])
      process.once(signal, () => server.close().catch(() => {}));
  });
  rmSync(file, { force: true });
}

async function connectSharedBrowser(config) {
  const file = sharedBrowserFile(config);
  if (!existsSync(file)) return null;
  try {
    const { wsEndpoint } = JSON.parse(readFileSync(file, "utf8"));
    return await chromium.connect(wsEndpoint, {
      timeout: 3000,
      slowMo: config.browser.slowMoMs || undefined,
    });
  } catch {
    console.warn(
      `   the browser listed in ${file} does not answer — launching one for this run.`,
    );
    return null;
  }
}

/** With `shared`, uses the browser `serveBrowser` keeps up; closing it then only disconnects. */
export async function launchBrowser(
  config,
  {
    headless = false,
    capture = "none",
    useStorageState = true,
    shared = false,
  } = {},
) {
  const adapter = await resolveAdapter(config);
  const { viewport, maximize, locale, timezone, slowMoMs } = config.browser;

  const sharedBrowser = shared ? await connectSharedBrowser(config) : null;
  const browser =
    sharedBrowser ??
    (await chromium.launch({
      ...launchOptions(config, { headless, capture }),
      slowMo: slowMoMs || undefined,
    }));

  // With screen capture the OS window is what gets recorded, so it is sized directly and the
  // viewport left unemulated. A headless or shared browser has no window of this run's to size.
  const ownWindow = capture === "screen" && !headless && !sharedBrowser;
  const fillScreen = maximize && !headless && !sharedBrowser;

  const statePath = config.paths.stateFile;
  const context = await browser.newContext({
    viewport: ownWindow ? null : viewport,
    deviceScaleFactor:
      capture === "playwright" ? screencastScale(config) : undefined,
    locale,
    timezoneId: timezone,
    ignoreHTTPSErrors: true,
    reducedMotion: "no-preference",
    storageState:
      useStorageState && existsSync(statePath) ? statePath : undefined,
  });

  await context.addInitScript(
    overlaySource(await overlayTheme(config), [
      new URL(config.target.baseUrl).origin,
    ]),
  );
  // A tel: or mailto: link hands the URL to the operating system, which may throw a "choose an
  // app" dialog over the recording, so swallow those activations before the browser acts.
  await context.addInitScript(() => {
    const blockExternal = (event) => {
      const anchor = event
        .composedPath()
        .find((node) => node?.tagName === "A" && node.href);
      if (!anchor) return;
      try {
        if (!/^https?:$/.test(new URL(anchor.href).protocol))
          event.preventDefault();
      } catch {}
    };
    document.addEventListener("click", blockExternal, true);
    document.addEventListener("auxclick", blockExternal, true);
  });
  await adapter.onContextReady(context, config);

  const page = await context.newPage();
  // Helpers that only get handed a page still need to know which app they are driving.
  page.__director = { config, adapter };
  if (fillScreen) await maximizeWindow(context, page);
  else if (ownWindow) await fitWindowToViewport(context, page, viewport);
  page.on("pageerror", (e) =>
    console.warn(`   page error: ${String(e).slice(0, 200)}`),
  );
  return { browser, context, page, statePath, shared: !!sharedBrowser };
}

async function fitWindowToViewport(context, page, viewport) {
  const measure = () =>
    page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
  try {
    const cdp = await context.newCDPSession(page);
    const { windowId } = await cdp.send("Browser.getWindowForTarget");
    let inner = await measure();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const dw = viewport.width - inner.width;
      const dh = viewport.height - inner.height;
      if (!dw && !dh) break;
      const { bounds } = await cdp.send("Browser.getWindowBounds", {
        windowId,
      });
      await cdp.send("Browser.setWindowBounds", {
        windowId,
        bounds: { width: bounds.width + dw, height: bounds.height + dh },
      });
      await page
        .waitForFunction(
          ([w, h]) => window.innerWidth !== w || window.innerHeight !== h,
          [inner.width, inner.height],
          { timeout: 1000 },
        )
        .catch(() => {});
      inner = await measure();
    }
    await cdp.detach();
    if (inner.width !== viewport.width || inner.height !== viewport.height)
      console.warn(
        `   viewport is ${inner.width}x${inner.height}, not the configured ` +
          `${viewport.width}x${viewport.height} — the screen may be too small for it.`,
      );
  } catch (error) {
    console.warn(`   could not size the window: ${error.message}`);
  }
}
/** --start-maximized is ignored for pages opened after launch, so ask the browser directly. */
async function maximizeWindow(context, page) {
  try {
    const cdp = await context.newCDPSession(page);
    const { windowId } = await cdp.send("Browser.getWindowForTarget");
    // Chrome refuses a state change while the window is already maximized on some builds.
    await cdp
      .send("Browser.setWindowBounds", {
        windowId,
        bounds: { windowState: "normal" },
      })
      .catch(() => {});
    await cdp.send("Browser.setWindowBounds", {
      windowId,
      bounds: { windowState: "maximized" },
    });
    await cdp.detach();
  } catch (error) {
    console.warn(`   could not maximize the window: ${error.message}`);
  }
}

export async function saveStorageState(context, statePath) {
  mkdirSync(dirname(statePath), { recursive: true });
  // Concurrent runs share this file, so swap it in whole rather than write it in place.
  const tmp = `${statePath}.${process.pid}.tmp`;
  await context.storageState({ path: tmp });
  renameSync(tmp, statePath);
}

/**
 * The app is ready when its adapter says so. Config comes off the page so the many small probe
 * scripts can keep calling this with nothing but a page.
 */
export async function waitForApp(page, timeout = 60000) {
  const config = configFor(page);
  await adapterFor(page, config).waitForApp(page, config, timeout);
}

/** Lets the adapter start whatever tracing helps diagnose a take that goes wrong. */
export async function startAppDiagnostics(page) {
  await adapterFor(page, configFor(page)).onRecordingStart(page);
}

export async function dumpAppDiagnostics(page) {
  const adapter = adapterFor(page, configFor(page));
  return adapter.dumpDiagnostics ? adapter.dumpDiagnostics(page) : [];
}
