/**
 * Prints the layout around the weergave table: what sits above it (toolbar/actions) and below it
 * (summary/totals bar), plus the shape of a data row. Used to script the acties/totalen scenes.
 *
 *   node scripts/dump-chrome.mjs "<url>" [--click "<selector>"] [--keys "Control+y"]
 */
import { loadConfig } from "../src/config.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";

const args = process.argv.slice(2);
const url = args[0];
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const clickSelector = flag("--click");
const keys = flag("--keys");
if (!url) {
  console.error(
    'usage: node scripts/dump-chrome.mjs "<url>" [--click "<sel>"] [--keys "<keys>"]',
  );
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

if (clickSelector) {
  await page
    .locator(clickSelector)
    .first()
    .click({ timeout: 10000 })
    .catch((e) => console.error(`click failed: ${e.message.split("\n")[0]}`));
  await page.waitForTimeout(1500);
}
if (keys) {
  await page.keyboard.press(keys);
  await page.waitForTimeout(2500);
}

const report = await page.evaluate(() => {
  const deepFind = (tag) => {
    const walk = (root) => {
      for (const el of root.querySelectorAll("*")) {
        if (el.tagName.toLowerCase() === tag) return el;
        if (el.shadowRoot) {
          const hit = walk(el.shadowRoot);
          if (hit) return hit;
        }
      }
      return null;
    };
    return walk(document);
  };

  const label = (el) => {
    const cls = String(el.className || "")
      .split(" ")
      .filter(Boolean)
      .slice(0, 3)
      .join(".");
    const r = el.getBoundingClientRect();
    return {
      sel: el.tagName.toLowerCase() + (cls ? `.${cls}` : ""),
      role: el.getAttribute("role") || undefined,
      testId: el.getAttribute("data-testid") || undefined,
      label: el.getAttribute("aria-label") || undefined,
      text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60),
      box: `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`,
    };
  };

  const table = deepFind("afas-table");
  if (!table) return { error: "afas-table not found" };
  const tableBox = table.getBoundingClientRect();

  // Everything visible outside the table, split by whether it sits above or below it.
  const above = [];
  const below = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (table.contains(el) || el.contains(table)) {
        if (el.shadowRoot) walk(el.shadowRoot);
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width > 60 && r.height > 12 && r.height < 200) {
        const entry = label(el);
        if (r.bottom <= tableBox.top + 4) above.push(entry);
        else if (r.top >= tableBox.bottom - 4) below.push(entry);
      }
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);

  const firstRow =
    table.shadowRoot?.querySelector("tbody tr") ??
    table.querySelector("tbody tr");
  const cells = firstRow
    ? [...firstRow.children].slice(0, 6).map((td) => ({
        ...label(td),
        children: [...td.children].map((c) => c.tagName.toLowerCase()),
      }))
    : [];

  const headerCells = [...(table.shadowRoot ?? table).querySelectorAll("th")]
    .slice(0, 3)
    .map((th) => ({
      ...label(th),
      children: [...th.children].map((c) => c.tagName.toLowerCase()),
    }));

  const buttons = [];
  const walkButtons = (root) => {
    for (const el of root.querySelectorAll(
      "button, [role=button], afas-button",
    )) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.top < tableBox.top + 8) {
        buttons.push({
          ...label(el),
          title: el.getAttribute("title") || undefined,
        });
      }
    }
    for (const el of root.querySelectorAll("*"))
      if (el.shadowRoot) walkButtons(el.shadowRoot);
  };
  walkButtons(document);

  return {
    tableBox: `${Math.round(tableBox.x)},${Math.round(tableBox.y)} ${Math.round(tableBox.width)}x${Math.round(tableBox.height)}`,
    above,
    below,
    headerCells,
    cells,
    buttons,
  };
});

console.log(JSON.stringify(report, null, 2));
await browser.close();
