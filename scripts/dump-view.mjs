/**
 * Dumps candidate selectors for the table-based scenes on a given view URL.
 *
 *   node scripts/dump-view.mjs "https://your-app.example.com/demo/..."
 */
import { loadConfig } from "../src/config.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";

const url = process.argv[2];
if (!url) {
  console.error('usage: node scripts/dump-view.mjs "<weergave url>"');
  process.exit(1);
}

const config = loadConfig();
const { browser, page } = await launchBrowser(config, {
  capture: "none",
  useStorageState: true,
});

await page.goto(url, { waitUntil: "domcontentloaded" });
await waitForApp(page);
await page.waitForTimeout(4000);

const report = await page.evaluate(() => {
  const all = [];
  const walk = (root, depth) => {
    for (const el of root.querySelectorAll("*")) {
      all.push({ el, depth });
      if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
    }
  };
  walk(document, 0);

  const visible = ({ el }) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const tally = (predicate) => {
    const counts = new Map();
    for (const entry of all.filter(visible)) {
      if (!predicate(entry.el)) continue;
      const tag = entry.el.tagName.toLowerCase();
      const key = entry.el.getAttribute("role")
        ? `${tag}[role=${entry.el.getAttribute("role")}]`
        : tag;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, v]) => `${k} \u00d7${v}`);
  };

  const customElements = [
    ...new Set(
      all
        .filter(visible)
        .map((e) => e.el.tagName.toLowerCase())
        .filter((t) => t.includes("-")),
    ),
  ].sort();

  return {
    url: location.href,
    title: document.title,
    customElements,
    gridLike: tally(
      (el) =>
        ["grid", "table", "treegrid"].includes(el.getAttribute("role")) ||
        el.tagName === "TABLE" ||
        /table|grid/i.test(el.tagName),
    ),
    headers: tally(
      (el) => el.getAttribute("role") === "columnheader" || el.tagName === "TH",
    ),
    rows: tally(
      (el) => el.getAttribute("role") === "row" || el.tagName === "TR",
    ),
    toolbarLike: tally((el) =>
      /toolbar|action|summary|total|status/i.test(el.tagName),
    ),
    firstHeaderTexts: all
      .filter(visible)
      .filter(
        (e) =>
          e.el.getAttribute("role") === "columnheader" || e.el.tagName === "TH",
      )
      .slice(0, 6)
      .map((e) => e.el.textContent.trim().slice(0, 30)),
  };
});

console.log(JSON.stringify(report, null, 2));
await browser.close();
