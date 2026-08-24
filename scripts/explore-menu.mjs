import { loadConfig } from "../src/config.mjs";
import { launchBrowser } from "../src/browser.mjs";
const config = await loadConfig();
const { browser, page } = await launchBrowser(config);
await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(9000);
console.log("url", page.url());
const dump = async (label) => {
  const items = await page.evaluate(() => {
    const roots = [document];
    const walk = (r) => { for (const el of r.querySelectorAll("*")) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); } };
    walk(document);
    const out = [];
    for (const r of roots) for (const a of r.querySelectorAll("a[href]")) {
      const t = a.textContent.trim().slice(0, 40);
      if (t) out.push(t + " -> " + a.getAttribute("href"));
    }
    return [...new Set(out)];
  });
  console.log("---", label, items.length);
  console.log(items.slice(0, 80).join("\n"));
};
await dump("start");
await page.locator('button[aria-label="Toon het menu"]').click().catch((e) => console.log("menu click failed", String(e).slice(0, 60)));
await page.waitForTimeout(3000);
await dump("menu open");
const texts = await page.evaluate(() => {
  const roots = [document];
  const walk = (r) => { for (const el of r.querySelectorAll("*")) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); } };
  walk(document);
  const out = [];
  for (const r of roots) for (const el of r.querySelectorAll("*")) {
    if (el.children.length) continue;
    const t = (el.textContent || "").trim();
    const b = el.getBoundingClientRect();
    if (t && b.width > 0 && b.height > 0) out.push(t.slice(0, 40) + " @" + Math.round(b.x) + "," + Math.round(b.y));
  }
  return [...new Set(out)];
});
console.log("--- visible texts", texts.length);
console.log(texts.slice(0, 120).join("\n"));
await browser.close();
