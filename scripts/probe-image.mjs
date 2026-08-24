import { loadConfig } from "../src/config.mjs";
import { launchBrowser, waitForApp } from "../src/browser.mjs";

const config = loadConfig();
const { browser, page } = await launchBrowser(config);
await waitForApp(page);
await page.goto(
  `${config.target.baseUrl}/${config.target.environment}/process?start=App.EntityList&title=Huisstijl`,
  { waitUntil: "domcontentloaded" },
);
await page.waitForSelector("afas-table");
await page.waitForTimeout(6000);

const imgs = await page.locator("afas-table tbody td img.cell-image").all();
console.log("cell-image count:", imgs.length);
for (const [i, img] of imgs.entries()) {
  console.log(i, {
    id: await img.getAttribute("data-image-id"),
    src: (await img.getAttribute("src"))?.slice(0, 80),
    box: await img.boundingBox(),
  });
}

if (imgs.length) {
  await imgs[0].click();
  await page.waitForTimeout(2500);
  console.log(
    "lightbox present:",
    await page.evaluate(() =>
      Boolean(
        document.querySelector(
          "afas-light-box, .LightBox, [class*=ightbox], [class*=ightBox]",
        ),
      ),
    ),
  );
  console.log("dialog roles:", await page.locator('[role="dialog"]').count());
}

await browser.close();
