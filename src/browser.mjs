import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { overlaySource } from "./overlay.mjs";
import { rootPath } from "./config.mjs";

/**
 * Redirects the hosted environment's podium-js bundle to the locally served build.
 * This replaces the Requestly extension setup from the profit-web skill: Playwright can do the
 * same redirect plus the CSP strip in-process, so the demo run needs no browser extension and is
 * reproducible on any machine.
 */
async function applyFuturizer(context, config) {
  const { localBundleUrl, stripCsp } = config.futurize;

  // Playwright gives precedence to the most recently registered route, so the generic asset
  // rule is registered first and the hashed entry point last. The other way around a stale
  // prod-vs-local content hash makes the app load a bundle that does not exist locally.
  await context.route(/\/podium-js\/(.+)$/i, async (route) => {
    if (route.request().url().startsWith(localBundleUrl))
      return route.continue();
    const rest = new URL(route.request().url()).pathname
      .split("/podium-js/")
      .slice(1)
      .join("/podium-js/");
    await serveLocal(route, `${localBundleUrl}/podium-js/${rest}`);
  });

  await context.route(
    /\/podium-js\/podium-js\.[^./]+\.js(\?.*)?$/i,
    async (route) => {
      // The proxy module imports the real hashed bundle from the local server; leaving that
      // request alone is what breaks the redirect loop back onto the proxy module itself.
      if (route.request().url().startsWith(localBundleUrl))
        return route.continue();
      await serveLocal(route, `${localBundleUrl}/podium-js.js`);
    },
  );

  if (stripCsp) {
    await context.route("**/*", async (route) => {
      const request = route.request();
      // The AD host answers the sign-in handshake with Negotiate/NTLM, which Playwright's request
      // context cannot speak: it hangs until the timeout. Only Chromium itself can complete it.
      if (
        request.resourceType() !== "document" ||
        new URL(request.url()).pathname.includes("/authentication/")
      )
        return route.fallback();
      try {
        const response = await route.fetch({ timeout: 20000 });
        const headers = { ...response.headers() };
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase().startsWith("content-security-policy"))
            delete headers[key];
        }
        await route.fulfill({ response, headers });
      } catch (error) {
        console.warn(
          `⚠️  futurizer: could not re-fetch ${request.url()} to strip the CSP (${error.message.split("\n")[0]}) — letting the browser load it.`,
        );
        await route.fallback();
      }
    });
  }
}

async function serveLocal(route, url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`local bundle ${res.status}`);
    await route.fulfill({
      status: 200,
      headers: {
        "content-type":
          res.headers.get("content-type") ?? "application/javascript",
        "access-control-allow-origin": "*",
        "cache-control": "no-store",
      },
      body: Buffer.from(await res.arrayBuffer()),
    });
  } catch (error) {
    console.warn(
      `⚠️  futurizer: ${url} unavailable (${error.message}) — serving the hosted asset instead.`,
    );
    await route.continue();
  }
}

export async function launchBrowser(
  config,
  { headless = false, capture = "none", useStorageState = true } = {},
) {
  const {
    viewport,
    windowPosition,
    maximize,
    locale,
    timezone,
    storageState,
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

  const statePath = rootPath(storageState);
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
  if (config.futurize.enabled) await applyFuturizer(context, config);

  const page = await context.newPage();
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
  mkdirSync(rootPath("state"), { recursive: true });
  await context.storageState({ path: statePath });
}

/**
 * Profit Web keeps its PVM state on the server, so a reload does not reset the session.
 * Waiting for the app root plus a settled network is enough to know the view is interactive.
 */
export async function waitForApp(page, timeout = 60000) {
  await page.waitForLoadState("domcontentloaded");
  await page
    .waitForFunction(
      () =>
        !!window.afasApp ||
        !!document.querySelector(
          "afas-application, .podium-application, [data-podium-root]",
        ),
      null,
      { timeout },
    )
    .catch(() =>
      console.warn(
        "⚠️  app root not detected within timeout — continuing anyway.",
      ),
    );
  await page.waitForLoadState("networkidle").catch(() => {});
}

/** Starts the in-app WebSocket recorder so a failed take can be diagnosed from the PVM traffic. */
export async function startPvmRecording(page) {
  await page
    .evaluate(() => window.afasApp?.dev?.services?.pubSub?.startRecording?.())
    .catch(() => {});
}

export async function dumpPvmRecording(page) {
  return page
    .evaluate(
      () => window.afasApp?.dev?.services?.pubSub?.recordedMessages ?? [],
    )
    .catch(() => []);
}
