import {
  launchBrowser,
  waitForApp,
  startAppDiagnostics,
} from "./browser.mjs";

/**
 * Opens the app with a click-to-inspect layer so scene selectors can be filled in quickly.
 * Alt-click any element and a copy-pasteable selector is printed in this terminal.
 */
export async function probe(config) {
  const { browser, context, page } = await launchBrowser(config, {
    capture: "none",
  });

  await context.exposeBinding("__demoPick", async (_source, info) => {
    console.log(`\n📍 ${info.label}`);
    for (const candidate of info.candidates) console.log(`   ${candidate}`);
  });

  await context.addInitScript(() => {
    const describe = (el) => {
      const out = [];
      const text = (el.innerText ?? "").trim().split("\n")[0];
      if (el.getAttribute?.("data-testid"))
        out.push(`{ testId: "${el.getAttribute("data-testid")}" }`);
      if (el.getAttribute?.("aria-label"))
        out.push(
          `{ role: "${el.getAttribute("role") ?? "button"}", name: "${el.getAttribute("aria-label")}" }`,
        );
      if (text && text.length < 40) out.push(`{ text: "${text}" }`);
      if (el.id) out.push(`#${el.id}`);
      const tag = el.tagName.toLowerCase();
      const cls = [...el.classList]
        .filter((c) => !/^(ng-|css-|sc-)/.test(c))
        .slice(0, 2);
      out.push(cls.length ? `${tag}.${cls.join(".")}` : tag);
      return out;
    };

    window.addEventListener(
      "click",
      (event) => {
        if (!event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        const path = event.composedPath();
        const el = path[0];
        const chain = path
          .filter((n) => n.tagName)
          .slice(0, 4)
          .map((n) => n.tagName.toLowerCase())
          .reverse()
          .join(" > ");
        window.__demoPick({ label: chain, candidates: describe(el) });
        window.__demo?.highlight?.(
          el.id ? `#${el.id}` : el.tagName.toLowerCase(),
          "geselecteerd",
        );
      },
      true,
    );
  });

  await page.goto(config.target.startUrl, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await startAppDiagnostics(page);
  console.log(
    "\n🔍 Probe mode. Navigate to the screen you want to script and ALT-CLICK elements.\n" +
      "   Suggested selectors appear here. Press Ctrl+C when done.\n",
  );
  await new Promise(() => {});
}
