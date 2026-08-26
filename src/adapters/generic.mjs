/**
 * Assumes nothing about the app beyond it being a web page: navigation is a plain page load and
 * "ready" is whatever `app.readySelector` says, if anything. An app with its own router or boot
 * sequence deserves a real adapter — see afas.mjs for a worked example.
 */
export default {
  name: "generic",

  async onContextReady() {},

  async waitForApp(page, config, timeout) {
    await page.waitForLoadState("domcontentloaded");
    const selector = config.app?.readySelector;
    if (selector) {
      await page
        .waitForSelector(selector, { timeout })
        .catch(() =>
          console.warn(
            `⚠️  app.readySelector "${selector}" not found within timeout — continuing anyway.`,
          ),
        );
    }
    await page.waitForLoadState("networkidle").catch(() => {});
  },

  /** False means "not handled": the caller falls back to a plain page.goto. */
  async navigate() {
    return false;
  },

  async afterLoad() {},

  async onRecordingStart() {},

  async needsLogin(page, config) {
    const selector = config.app?.loginSelector;
    if (!selector) return false;
    return page
      .locator(selector)
      .first()
      .isVisible({ timeout: 1500 })
      .catch(() => false);
  },

  /** What `auth` waits for. With no login configured there is nothing to wait for. */
  async isSignedIn(context, config) {
    for (const page of context.pages()) {
      if (page.isClosed()) continue;
      if (!(await this.needsLogin(page, config))) return true;
    }
    return false;
  },

  /** Extra `doctor` rows, as [label, ok, hint]. */
  async doctorChecks() {
    return [];
  },

  actions: {},
};
