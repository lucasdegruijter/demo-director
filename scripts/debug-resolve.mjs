/**
 * Reports what the injected overlay's resolve() actually sees in the recorder's own browser,
 * for selectors that highlight reports as "not found".
 *
 *   node scripts/debug-resolve.mjs "afas-table thead" "afas-table td.cell button"
 */
import { loadConfig } from "../src/config.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";

const selectors = process.argv.slice(2);
if (!selectors.length) {
  console.error('usage: node scripts/debug-resolve.mjs "<selector>" [...]');
  process.exit(1);
}

const config = loadConfig();
const { browser, context, page } = await launchBrowser(config);

await page.goto(config.target.viewUrl, { waitUntil: "domcontentloaded" });
await page.waitForLoadState("networkidle").catch(() => {});
await waitForApp(page);
await page.waitForTimeout(2500);

const overlayPresent = await page.evaluate(() => !!window.__demo);
console.log(`window.__demo present: ${overlayPresent}`);
console.log(`url: ${page.url()}`);
const src = await page.evaluate(() => String(window.__demo?.resolve));
console.log("----- resolve() source as the page sees it -----");
console.log(src);
console.log("-----------------------------------------------");

const dom = await page.evaluate(() => {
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
  const tables = [];
  for (const root of roots(document)) {
    for (const el of root.querySelectorAll?.("afas-table") ?? []) {
      const r = el.getBoundingClientRect();
      tables.push({
        shadow: !!el.shadowRoot,
        rect: `${Math.round(r.width)}x${Math.round(r.height)}`,
        theadInShadow: el.shadowRoot?.querySelectorAll("thead").length ?? 0,
        theadDeep: roots(el.shadowRoot ?? el).reduce(
          (n, rt) => n + (rt.querySelectorAll?.("thead").length ?? 0),
          0,
        ),
      });
    }
  }
  const theadAnywhere = roots(document).reduce(
    (n, rt) => n + (rt.querySelectorAll?.("thead").length ?? 0),
    0,
  );
  return { tables, theadAnywhere, shadowRootCount: roots(document).length };
});
console.log(JSON.stringify(dom, null, 2));

for (const sel of selectors) {
  const trace = await page.evaluate((s) => {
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
    const all = (from, sub) => {
      const out = [];
      for (const root of roots(from))
        out.push(...(root.querySelectorAll?.(sub) ?? []));
      return out;
    };
    const parts = s.split(/\s+/).filter(Boolean);
    const steps = [];
    let scope = document;
    for (const part of parts) {
      const found = all(scope, part);
      steps.push({
        part,
        count: found.length,
        scopeKind: scope.constructor?.name,
      });
      if (!found.length) break;
      scope = found[0].shadowRoot ?? found[0];
    }
    return { fastPathCount: all(document, s).length, steps };
  }, sel);
  console.log(`\n${sel}\n  trace -> ${JSON.stringify(trace)}`);

  const info = await page.evaluate((s) => {
    const el = window.__demo?.resolve(s);
    if (!el) return { resolved: false };
    const r = el.getBoundingClientRect();
    return {
      resolved: true,
      tag: el.tagName?.toLowerCase(),
      cls: String(el.className || "").slice(0, 60),
      rect: `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`,
    };
  }, sel);
  const pw = await page
    .locator(sel)
    .count()
    .catch(() => "n/a");
  console.log(
    `\n${sel}\n  overlay.resolve -> ${JSON.stringify(info)}\n  playwright count -> ${pw}`,
  );
}

await context.close();
await browser.close();
