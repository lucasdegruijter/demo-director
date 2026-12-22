import { sleep } from "../shell.mjs";

// A fast dry run keeps a third of the pause; a run that outpaces the app fails on its next wait.
const settle = (page, ms) =>
  sleep(page.__director?.fast ? Math.ceil(ms / 3) : ms);

/**
 * AFAS Profit Web. The app boots a client-side router onto `window.afasApp`, keeps its view state
 * on the server (PVM), and is normally served with a hosted podium-js bundle that a developer wants
 * to swap for a local build.
 */

/** Redirects the hosted environment's podium-js bundle to the locally served build. */
async function applyFuturizer(context, config) {
  const { localBundleUrl } = config.futurize;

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
}

// Redirects are left to the browser, so the sign-in hops still run in Chromium.
async function rewriteAppDocuments(context, config, { stripCsp, bundleHost }) {
  const appOrigin = new URL(config.target.baseUrl).origin;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // The sign-in handshake is Negotiate/NTLM, which only Chromium itself can complete.
    if (
      request.resourceType() !== "document" ||
      request.method() !== "GET" ||
      url.origin !== appOrigin ||
      url.pathname.includes("/authentication/")
    )
      return route.fallback();
    try {
      const response = await route.fetch({ timeout: 20000, maxRedirects: 0 });
      const headers = { ...response.headers() };
      if (stripCsp)
        for (const key of Object.keys(headers))
          if (key.toLowerCase().startsWith("content-security-policy"))
            delete headers[key];
      let body = await response.body();
      if (bundleHost?.from && body.includes(bundleHost.from))
        body = Buffer.from(
          body.toString("utf8").replaceAll(bundleHost.from, bundleHost.to),
        );
      await route.fulfill({ response, headers, body });
    } catch (error) {
      console.warn(
        `⚠️  afas: could not re-fetch ${request.url()} (${error.message.split("\n")[0]}) — letting the browser load it.`,
      );
      await route.fallback();
    }
  });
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

const appIsRunning = (page) =>
  page.evaluate(() => !!window.afasApp?.dev?.navigate).catch(() => false);

const isProcess = (url) => /process\?start=/.test(url);

/**
 * The development build announces that Profit has no private key for the data with a modal, and
 * leaves the view spinning until it is acknowledged. It is build noise, not a failure.
 */
async function dismissDevKeyDialog(page) {
  const dialog = page.locator('afas-dialog:has-text("Duplicate key found")');
  try {
    await dialog.waitFor({ state: "visible", timeout: 6000 });
    await dialog.getByRole("button", { name: "OK" }).click({ timeout: 3000 });
  } catch {
    // No dialog on this view.
  }
}

/** Client-side navigation through the app's router. Returns false when it is not usable. */
async function inAppNavigate(page, url, prefix) {
  try {
    if (new URL(url).origin !== new URL(page.url()).origin) return false;
  } catch {
    return false;
  }
  return page
    .evaluate(
      ([full, root]) => {
        const target = new URL(full);
        // The router expects a decoded path below the environment segment, which afasApp.rootPath
        // does not include — it is "/" even when the app is served from /erp1.
        const query = target.search
          ? `?${[...target.searchParams].map(([k, v]) => `${k}=${v}`).join("&")}`
          : "";
        let path = decodeURI(target.pathname) + query + target.hash;
        if (root && path.startsWith(root))
          path = path.slice(root.length) || "/";
        window.afasApp.dev.navigate(path);
        return true;
      },
      [url, prefix],
    )
    .catch(() => false);
}

/**
 * The router silently drops a navigation now and then, leaving the app on the page it was already
 * showing. Every action that follows then runs against the wrong screen, so confirm the landing.
 */
async function navigatedTo(page, url) {
  const wanted = new URL(url);
  const start = wanted.searchParams.get("start");
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const current = new URL(page.url());
    const arrived = start
      ? current.searchParams.get("start") === start
      : decodeURI(current.pathname) === decodeURI(wanted.pathname);
    if (arrived) return true;
    await sleep(100);
  }
  return false;
}

/** True when any open tab has a booted app, i.e. we are past the AOL login. */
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

// Only plain data is walked: the app runtime behind it never ends.
async function pvmWebIds(page, action, value) {
  const webId = action.webId ?? value?.webId;
  if (webId != null) return [webId];
  const find = action.find ?? value?.find;
  if (!find) throw new Error("pvm action needs a webId or a find");
  const ids = await page.evaluate((wanted) => {
    const found = new Set();
    const seen = new Set();
    const isData = (node) =>
      Array.isArray(node) || Object.getPrototypeOf(node) === Object.prototype;
    const matches = (node) =>
      Object.entries(wanted).every(([key, v]) => String(node[key]) === String(v));
    const walk = (node, depth) => {
      if (!node || typeof node !== "object" || seen.has(node) || depth > 40)
        return;
      if (!isData(node)) return;
      seen.add(node);
      if (node.WebId != null && matches(node)) found.add(String(node.WebId));
      for (const child of Object.values(node)) walk(child, depth + 1);
    };
    walk(window.afasApp?.dev?.inspect()?.formStack, 0);
    return [...found];
  }, find);
  if (!ids.length)
    throw new Error(`no view-model object matches ${JSON.stringify(find)}`);
  return ids;
}

const lastReload = new WeakMap();

// A redirect's landing page is not routed, so it misses the bundle rewrite until loaded again.
async function reloadUnbootedApp(context, config) {
  const appOrigin = new URL(config.target.baseUrl).origin;
  for (const page of context.pages()) {
    if (page.isClosed() || Date.now() - (lastReload.get(page) ?? 0) < 10000)
      continue;
    const url = new URL(page.url());
    if (url.origin !== appOrigin || url.pathname.includes("/authentication/"))
      continue;
    const settled = await page
      .waitForLoadState("load", { timeout: 1000 })
      .then(() => true)
      .catch(() => false);
    if (!settled) continue;
    await sleep(3000);
    if (await page.evaluate(() => !!window.afasApp).catch(() => true)) continue;
    lastReload.set(page, Date.now());
    await page
      .goto(page.url(), { waitUntil: "domcontentloaded" })
      .catch(() => {});
  }
}

export default {
  name: "afas",

  async onContextReady(context, config) {
    const futurize = !!config.futurize?.enabled;
    if (futurize) await applyFuturizer(context, config);
    const stripCsp = futurize && !!config.futurize.stripCsp;
    if (stripCsp || config.bundleHost?.from)
      await rewriteAppDocuments(context, config, {
        stripCsp,
        bundleHost: config.bundleHost,
      });
  },

  /**
   * Profit Web keeps its PVM state on the server, so a reload does not reset the session.
   * Waiting for the app root plus a settled network is enough to know the view is interactive.
   */
  async waitForApp(page, config, timeout) {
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
  },

  /**
   * A full page load of a deep link fails on the local dev server ("onverwachte server fout"), so
   * route through the app's own router whenever it is already running. The app also keeps the
   * running process when only the query string changes, so a direct jump from one view to another
   * silently keeps showing the old one — hence the detour past home.
   */
  async navigate(page, config, url) {
    const prefix = `/${config.target.environment}`;
    let arrived = false;
    if (await appIsRunning(page)) {
      for (let attempt = 0; attempt < 3 && !arrived; attempt += 1) {
        if (isProcess(url) && isProcess(page.url())) {
          // Starting the next process before the previous session has torn down trips the app's
          // "Previous notification handler was not properly removed", so let home settle first.
          await inAppNavigate(page, config.target.startUrl, prefix);
          await navigatedTo(page, config.target.startUrl);
          await page.waitForLoadState("networkidle").catch(() => {});
          await settle(page, 3000);
        }
        if (!(await inAppNavigate(page, url, prefix))) break;
        await page.waitForLoadState("networkidle").catch(() => {});
        await dismissDevKeyDialog(page);
        arrived = await navigatedTo(page, url);
      }
    }
    if (arrived) return true;
    if (isProcess(url) && isProcess(page.url())) {
      await page.goto(config.target.startUrl, {
        waitUntil: "domcontentloaded",
      });
      await settle(page, 3500);
    }
    return false;
  },

  async afterLoad(page) {
    await dismissDevKeyDialog(page);
  },

  /** Starts the in-app WebSocket recorder so a failed take can be diagnosed from the PVM traffic. */
  async onRecordingStart(page) {
    await page
      .evaluate(() => window.afasApp?.dev?.services?.pubSub?.startRecording?.())
      .catch(() => {});
  },

  async needsLogin(page) {
    if (await appIsLoaded(page.context())) return false;
    if (/login|sts|oauth2|identity/i.test(page.url())) return true;
    return page
      .locator("input[type=password], .aol-login, [data-testid=login-tile]")
      .first()
      .isVisible({ timeout: 1500 })
      .catch(() => false);
  },

  async isSignedIn(context, config) {
    if (await appIsLoaded(context)) return true;
    if (config.bundleHost?.from) await reloadUnbootedApp(context, config);
    return false;
  },

  async doctorChecks(config) {
    if (!config.futurize?.enabled)
      return [["futurizer disabled (recording the deployed frontend)", true]];
    let ok = false;
    try {
      ok = (
        await fetch(`${config.futurize.localBundleUrl}/podium-js.js`, {
          method: "HEAD",
        })
      ).ok;
    } catch {
      ok = false;
    }
    return [
      [
        `local podium-js bundle (${config.futurize.localBundleUrl})`,
        ok,
        "Start the local bundle from the focus repo:\n" +
          "   pnpm -s run services:start podium-js-bundle podium-js-playground-server",
      ],
    ];
  },

  actions: {
    /** Not awaited: a command that asks a question finishes only once a later action answers it. */
    async pvmInvoke({ page }, action, value) {
      const target = action.target ?? value?.target;
      for (const webId of await pvmWebIds(page, action, value))
        await page.evaluate(
          ([id, command]) => {
            window.afasApp?.dev
              ?.inspect()
              ?.sendInvokeCommandEvent(id, command);
          },
          [webId, target],
        );
    },

    async pvmSet({ page }, action, value) {
      const target = action.target ?? value?.target;
      const newValue = action.newValue ?? value?.value;
      for (const webId of await pvmWebIds(page, action, value))
        await page.evaluate(
          ([id, property, v]) => {
            window.afasApp?.dev
              ?.inspect()
              ?.sendPropertyChangedEvent(id, property, v);
          },
          [webId, target, newValue],
        );
    },
  },

  /** Recorded PVM traffic, for diagnosing a take that went wrong. */
  async dumpDiagnostics(page) {
    return page
      .evaluate(
        () => window.afasApp?.dev?.services?.pubSub?.recordedMessages ?? [],
      )
      .catch(() => []);
  },
};
