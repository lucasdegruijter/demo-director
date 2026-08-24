import { loadConfig } from "../src/config.mjs";
import { launchBrowser } from "../src/browser.mjs";

const views = process.argv.slice(2);
const config = await loadConfig();
const { browser, page } = await launchBrowser(config);
for (const start of views) {
  const url = new URL(`process?start=${start}`, config.target.startUrl.replace(/home$/, "")).toString();
  await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const ok = await page.locator("afas-table").first().waitFor({ timeout: 25000 }).then(() => true).catch(() => false);
  if (!ok) { console.log(`${start}\n   ❌ no afas-table`); continue; }
  await page.waitForTimeout(3500);
  console.log("   url:", page.url(), "| title:", await page.title());
  const info = await page.evaluate(() => {
    const t = document.querySelector("afas-table");
    const r = t?.shadowRoot;
    if (!r) return { err: "no shadow" };
    const body = [...r.querySelectorAll("tbody tr.row")];
    const cells = [...r.querySelectorAll("tbody td.cell")];
    const bg = new Set(body.slice(0, 40).map((x) => getComputedStyle(x).backgroundColor));
    const inner = new Set();
    for (const c of cells.slice(0, 400)) for (const el of c.querySelectorAll("*")) inner.add(el.tagName.toLowerCase());
    return {
      rows: body.length,
      cols: r.querySelectorAll("th.header-cell:not(.selection-cell)").length,
      cellButtons: r.querySelectorAll("tbody td.cell button").length,
      imgs: r.querySelectorAll("tbody td.cell img, tbody td.cell svg").length,
      rowBgs: [...bg],
      selection: r.querySelector("td.selection-cell afas-checkbox") ? "multi" : r.querySelector("td.selection-cell afas-radio") ? "single" : "none",
      innerTags: [...inner].slice(0, 22),
    };
  });
  const actions = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().top > 40 && b.getBoundingClientRect().top < 90).map((b) => b.getAttribute("aria-label") || b.textContent.trim()).slice(0, 12));
  console.log(`${start}\n   rows=${info.rows} cols=${info.cols} sel=${info.selection} cellButtons=${info.cellButtons} imgs=${info.imgs}`);
  console.log(`   rowBgs=${JSON.stringify(info.rowBgs)}`);
  console.log(`   tags=${JSON.stringify(info.innerTags)}`);
  console.log(`   actions=${JSON.stringify(actions)}`);
}
await browser.close();
