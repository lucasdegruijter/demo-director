import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";
import { overlaySource } from "./overlay.mjs";
import { adapterFor, configFor, resolveAdapter } from "./adapters/index.mjs";

export async function launchBrowser(
  config,
  { headless = false, capture = "none", useStorageState = true } = {},
) {
  const adapter = await resolveAdapter(config);
  const {
    viewport,
    windowPosition,
    maximize,
    locale,
    timezone,
    slowMoMs,
  } = config.browser;

  // With screen capture the OS window is what gets recorded, so the window must be sized directly
  // and the page viewport left unemulated. Playwright's own recorder needs a fixed emulated viewport.
  const screenCapture = capture === "screen";
  const chromeHeight = 88; // title bar + toolbar, so the viewport itself ends up at the configured size
  // A fixed window size larger than the screen hangs off the edge and gets cropped by the desktop.
  const fillScreen = maximize && !headless;

  const browser = await chromium.launch({
    headless,
    slowMo: slowMoMs || undefined,
    args: [
      ...(fillScreen
        ? ["--start-maximized"]
        : [
            `--window-position=${windowPosition.x},${windowPosition.y}`,
            `--window-size=${viewport.width},${viewport.height + chromeHeight}`,
          ]),
      "--hide-crash-restore-bubble",
      "--disable-infobars",
      // LocalNetworkAccessChecks blocks the app's pubsub websocket once the futurizer has
      // pulled a bundle from localhost, which leaves the app stuck on "verbinding herstellen".
      "--disable-features=Translate,AutofillServerCommunication,LocalNetworkAccessChecks,PrivateNetworkAccessChecks",
      "--disable-blink-features=AutomationControlled",
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  });

  const statePath = config.paths.stateFile;
  const context = await browser.newContext({
    viewport: screenCapture ? null : viewport,
    locale,
    timezoneId: timezone,
    ignoreHTTPSErrors: true,
    reducedMotion: "no-preference",
    storageState:
      useStorageState && existsSync(statePath) ? statePath : undefined,
    recordVideo:
      capture === "playwright"
        ? { dir: config.paths.segments, size: viewport }
        : undefined,
  });

  await context.addInitScript(
    overlaySource(config.theme, [new URL(config.target.baseUrl).origin]),
  );
  // A cell can hold a tel: or mailto: link. Following one hands the URL to Windows, which throws a
  // "choose an app" dialog over the recording, so swallow those activations before the browser acts.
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
  page.on("pageerror", (e) =>
    console.warn(`   page error: ${String(e).slice(0, 200)}`),
  );
  return { browser, context, page, statePath };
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
  await context.storageState({ path: statePath });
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
