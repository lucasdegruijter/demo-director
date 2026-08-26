/**
 * Verifies the overlay under a strict CSP (style-src 'self', like the AFAS Online IDP) and checks
 * that it does not mount on foreign origins at all.
 */
import { chromium } from "playwright";
import { overlaySource } from "../src/overlay.mjs";
import { loadConfig } from "../src/config.mjs";

const config = loadConfig();
const allowed = new URL(config.target.baseUrl).origin;

const browser = await chromium.launch();
const context = await browser.newContext();
await context.addInitScript(overlaySource(config.theme, [allowed]));

await context.route("**/*", (route) =>
  route.fulfill({
    status: 200,
    contentType: "text/html",
    headers: {
      "content-security-policy": "default-src 'self'; style-src 'self'",
    },
    body: "<!doctype html><html><body><h1>page</h1></body></html>",
  }),
);

const check = async (url, expectMounted) => {
  const page = await context.newPage();
  await page.goto(url);
  await page.evaluate(() => window.__demo?.card("Test", "Sub")).catch(() => {});
  await page.waitForTimeout(700); // let the card's opacity transition settle
  const result = await page.evaluate(() => {
    const host = document.getElementById("__demo_overlay");
    if (!host) return { mounted: false, oversized: false };
    const card = host.shadowRoot.querySelector(".card");
    const layer = host.shadowRoot.querySelector(".layer");
    return {
      mounted: true,
      styled: getComputedStyle(layer).position === "fixed",
      cardVisible: getComputedStyle(card).opacity === "1",
      oversized: host.getBoundingClientRect().height > innerHeight + 1,
    };
  });
  const ok = expectMounted
    ? result.mounted && result.styled && result.cardVisible && !result.oversized
    : !result.mounted;
  console.log(`${ok ? "✅" : "❌"} ${url} → ${JSON.stringify(result)}`);
  await page.close();
  return ok;
};

// The second URL must be off the allowed host: the overlay should refuse to mount there.
const a = await check(`${allowed}/demo/home`, true);
const b = await check(process.env.SMOKE_FOREIGN_URL ?? "https://example.com/Account/Login", false);

await browser.close();
process.exit(a && b ? 0 : 1);
