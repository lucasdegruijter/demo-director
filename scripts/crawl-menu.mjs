import { loadConfig } from "../src/config.mjs";
import { launchBrowser } from "../src/browser.mjs";
const config = await loadConfig();
const { browser, page } = await launchBrowser(config);
const base = new URL(config.target.startUrl);
const links = async () =>
  page.evaluate(() => {
    const roots = [document];
    const walk = (r) => { for (const el of r.querySelectorAll("*")) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); } };
    walk(document);
    const out = [];
    for (const r of roots) for (const a of r.querySelectorAll("a[href]")) out.push([a.textContent.trim().replace(/\s+/g, " ").slice(0, 50), a.getAttribute("href")]);
    return out;
  });
await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(5000);
const seen = new Set();
const queue = ["submenu?id=App.EntityList"];
const found = [];
while (queue.length) {
  const href = queue.shift();
  if (seen.has(href)) continue;
  seen.add(href);
  await page.goto(new URL(href, base).toString(), { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2200);
  for (const [text, h] of await links()) {
    if (!h) continue;
    if (h.startsWith("submenu?") && !seen.has(h) && seen.size < 200) queue.push(h);
    if (h.startsWith("process?")) found.push(text + "  ->  " + h);
  }
}
console.log([...new Set(found)].join("\n"));
await browser.close();
