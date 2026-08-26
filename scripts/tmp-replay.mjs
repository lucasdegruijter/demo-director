import { loadConfig } from "../src/config.mjs";
import { loadScript } from "../src/scenes.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";
import { runActions } from "../src/actions.mjs";

const config = await loadConfig();
const script = loadScript(config);
const scene = script.scenes.find((s) => s.id === "filter");
const { browser, context, page } = await launchBrowser(config, {});
const ctx = { page, context, config, strict: false };

await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
await waitForApp(page);
await runActions(ctx, scene.setup);
await waitForApp(page);

const upTo = Number(process.argv[2] ?? 10);
for (const beat of scene.beats.slice(0, upTo)) {
  console.log(`--- ${beat.id}`);
  await runActions(ctx, beat.do);
}
await page.waitForTimeout(2000);
await page.screenshot({ path: `out/m-after-${upTo}.png` });

const state = await page.evaluate(() => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.tagName === "AFAS-DIALOG" && el.getBoundingClientRect().width)
        out.push(`dialog ${el.getAttribute("data-testid")}`);
      const a = el.getAttribute?.("aria-label");
      if (a && /^(Filter |Nieuw filter|Uitschakelen)/.test(a) && el.getBoundingClientRect().width)
        out.push(`${el.tagName} ${a}`);
      if (el.tagName === "BUTTON" && el.getAttribute("data-test") === "view-filter")
        out.push(`FUNNEL aria-label="${a}"`);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return out;
});
console.log(state.join("\n"));
await browser.close();
