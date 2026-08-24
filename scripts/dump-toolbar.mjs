/**
 * Lists the toolbar buttons visible in the recorder's own session, to compare against what a
 * manually logged-in browser shows.
 */
import { loadConfig } from "../src/config.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";

const config = loadConfig();
const { browser, context, page } = await launchBrowser(config);

await page.goto(config.target.viewUrl, { waitUntil: "domcontentloaded" });
await page.waitForLoadState("networkidle").catch(() => {});
await waitForApp(page);
await page.waitForTimeout(3000);

const info = await page.evaluate(() => {
  const roots = (from) => {
    const found = [from];
    const walk = (root) => {
      for (const el of root.querySelectorAll?.("*") ?? []) {
        if (el.shadowRoot) {
          found.push(el.shadowRoot);
          walk(el.shadowRoot);
        }
      }
    };
    walk(from);
    return found;
  };
  const buttons = [];
  const actionSets = [];
  for (const root of roots(document)) {
    for (const el of root.querySelectorAll?.("button") ?? []) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.top > 200) continue;
      buttons.push(
        `${JSON.stringify(el.getAttribute("aria-label") || el.textContent.trim().slice(0, 28))} @ ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`,
      );
    }
    for (const el of root.querySelectorAll?.('[class*="ActionSet"]') ?? []) {
      const r = el.getBoundingClientRect();
      actionSets.push(
        `${el.className} @ ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`,
      );
    }
  }
  const user = document.body.innerText.match(/EnYoi[^\n]*/)?.[0] ?? "?";
  return {
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    user,
    buttons: [...new Set(buttons)],
    actionSets: [...new Set(actionSets)],
  };
});

console.log(JSON.stringify(info, null, 2));

await context.close();
await browser.close();
