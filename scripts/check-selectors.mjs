/**
 * Resolves every selector used by the scene script against a real weergave and reports
 * match counts, so scenes are not scripted against selectors that silently never match.
 *
 *   node scripts/check-selectors.mjs "<weergave url>"
 */
import { loadConfig } from "../src/config.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";
import { loadScript } from "../src/scenes.mjs";

const url = process.argv[2];
if (!url) {
  console.error('usage: node scripts/check-selectors.mjs "<weergave url>"');
  process.exit(1);
}

const SELECTOR_KEYS = new Set([
  "click",
  "dblclick",
  "rightclick",
  "hover",
  "moveTo",
  "waitFor",
  "scroll",
  "fill",
  "type",
]);

/** Pull every CSS selector out of the scene script, remembering where it came from. */
function collectSelectors(script) {
  const found = new Map();
  const note = (selector, where) => {
    if (typeof selector !== "string" || !selector.trim()) return;
    if (!found.has(selector)) found.set(selector, new Set());
    found.get(selector).add(where);
  };

  for (const scene of script.scenes) {
    const actions = [
      ...(scene.setup ?? []),
      ...scene.beats.flatMap((b) => b.do ?? []),
    ];
    for (const raw of actions) {
      if (!raw || typeof raw !== "object") continue;
      for (const [key, value] of Object.entries(raw)) {
        if (key === "highlight" && value?.target) note(value.target, scene.id);
        else if (SELECTOR_KEYS.has(key)) {
          if (typeof value === "string") note(value, scene.id);
          else if (value?.css) note(value.css, scene.id);
        }
      }
    }
  }
  return found;
}

const config = loadConfig();
const script = loadScript(config);
const selectors = collectSelectors(script);

const { browser, page } = await launchBrowser(config, {
  capture: "none",
  useStorageState: true,
});
await page.goto(url, { waitUntil: "domcontentloaded" });
await waitForApp(page);
await page.waitForTimeout(4000);

let broken = 0;
for (const [selector, scenes] of selectors) {
  const total = await page
    .locator(selector)
    .count()
    .catch(() => -1);
  const visible =
    total > 0
      ? await page
          .locator(selector)
          .filter({ visible: true })
          .count()
          .catch(() => 0)
      : 0;
  const ok = visible > 0;
  if (!ok) broken += 1;
  console.log(
    `${ok ? "✅" : "❌"} ${String(visible).padStart(3)} vis /${String(total).padStart(4)} total  ${selector}   [${[...scenes].join(", ")}]`,
  );
}

console.log(
  `\n${selectors.size - broken}/${selectors.size} selectors resolve on this screen.`,
);
await browser.close();
