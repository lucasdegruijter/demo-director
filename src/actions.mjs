import { sleep } from "./shell.mjs";

const easeInOut = (t) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/** Accepts 'Opslaan', 'text=Opslaan', a CSS selector, or { role, name } / { text } / { css }. */
function locate(page, spec) {
  if (spec == null) throw new Error("action needs a target");
  if (typeof spec === "string") return page.locator(spec).first();
  if (spec.role)
    return page
      .getByRole(spec.role, { name: spec.name, exact: spec.exact ?? false })
      .first();
  if (spec.text)
    return page.getByText(spec.text, { exact: spec.exact ?? false }).first();
  if (spec.label) return page.getByLabel(spec.label).first();
  if (spec.testId) return page.getByTestId(spec.testId).first();
  if (spec.css) return page.locator(spec.css).first();
  throw new Error(`cannot resolve target: ${JSON.stringify(spec)}`);
}

/**
 * Moves the pointer along an eased path instead of teleporting, and keeps the drawn cursor in sync.
 * Playwright dispatches mouse events through CDP without moving the real OS pointer, so the overlay
 * cursor is what the recording actually shows.
 */
async function glide(page, x, y, { steps = 26, settleMs = 90 } = {}) {
  const from = page.__demoCursor ?? { x: x - 240, y: y - 160 };
  for (let i = 1; i <= steps; i += 1) {
    const t = easeInOut(i / steps);
    const at = { x: from.x + (x - from.x) * t, y: from.y + (y - from.y) * t };
    await page.mouse.move(at.x, at.y);
    await page
      .evaluate((p) => window.__demo?.cursor(p.x, p.y), at)
      .catch(() => {});
    await sleep(8);
  }
  page.__demoCursor = { x, y };
  await sleep(settleMs);
}

async function pointAt(page, spec, options = {}) {
  // A single-key action puts { target, ... } in `value`, so unwrap it here.
  const target = spec?.target ?? spec;
  const locator = locate(page, target);
  await locator
    .scrollIntoViewIfNeeded({ timeout: options.timeout ?? 15000 })
    .catch(() => {});
  const box = await locator.boundingBox({ timeout: options.timeout ?? 15000 });
  if (!box) throw new Error(`target has no box: ${JSON.stringify(target)}`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await glide(page, point.x, point.y, options);
  return { locator, point };
}

const overlay = (page, fn, ...args) =>
  page.evaluate(fn, ...args).catch(() => {});

const appIsRunning = (page) =>
  page.evaluate(() => !!window.afasApp?.dev?.navigate).catch(() => false);

/**
 * The development build announces that Profit has no private key for the data with a modal, and
 * leaves the view spinning until it is acknowledged. It is build noise, not a failure.
 */
async function dismissDevKeyDialog(page) {
  const dialog = page.locator('afas-dialog:has-text("Duplicate key found")');
  try {
    await dialog.waitFor({ state: "visible", timeout: 6000 });
    await dialog.getByRole("button", { name: "OK" }).click({ timeout: 3000 });
  } catch {
    // No dialog on this view.
  }
}

/** Client-side navigation through the app's router. Returns false when it is not usable. */
async function inAppNavigate(page, url, prefix) {
  try {
    if (new URL(url).origin !== new URL(page.url()).origin) return false;
  } catch {
    return false;
  }
  return page
    .evaluate(
      ([full, root]) => {
        const target = new URL(full);
        // The router expects a decoded path below the environment segment, which afasApp.rootPath
        // does not include — it is "/" even when the app is served from /erp1.
        const query = target.search
          ? `?${[...target.searchParams].map(([k, v]) => `${k}=${v}`).join("&")}`
          : "";
        let path = decodeURI(target.pathname) + query + target.hash;
        if (root && path.startsWith(root))
          path = path.slice(root.length) || "/";
        window.afasApp.dev.navigate(path);
        return true;
      },
      [url, prefix],
    )
    .catch(() => false);
}

/**
 * The router silently drops a navigation now and then, leaving the app on the page it was already
 * showing. Every action that follows then runs against the wrong screen, so confirm the landing.
 */
async function navigatedTo(page, url) {
  const wanted = new URL(url);
  const start = wanted.searchParams.get("start");
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const current = new URL(page.url());
    const arrived = start
      ? current.searchParams.get("start") === start
      : decodeURI(current.pathname) === decodeURI(wanted.pathname);
    if (arrived) return true;
    await sleep(500);
  }
  return false;
}

export function normaliseAction(raw) {
  if (typeof raw === "string")
    return { type: "wait", value: Number(raw) || 500 };
  const keys = Object.keys(raw);
  // The 'type' action shares its name with the discriminator field, so only treat a string as one.
  if (typeof raw.type === "string") return raw;
  if (keys.length === 1) return { type: keys[0], value: raw[keys[0]] };
  return { type: keys[0], value: raw[keys[0]], ...raw };
}

export async function runAction(ctx, rawAction) {
  const { page, config } = ctx;
  const action = normaliseAction(rawAction);
  const value = action.value;

  switch (action.type) {
    case "goto": {
      const named = {
        start: config.target.startUrl,
        view: config.target.viewUrl,
      };
      const target = named[value] ?? value;
      const url = /^https?:/i.test(target)
        ? target
        : new URL(
            target.replace("{environment}", config.target.environment),
            config.target.baseUrl,
          ).toString();
      // The app keeps the running process when only the query string changes, so a direct jump from
      // one view to another silently keeps showing the old one.
      const isProcess = (u) => /process\?start=/.test(u);
      // A full page load of a deep link fails on the local dev server ("onverwachte server fout"),
      // so route through the app's own router whenever it is already running.
      let arrived = false;
      if (await appIsRunning(page)) {
        const prefix = `/${config.target.environment}`;
        for (let attempt = 0; attempt < 3 && !arrived; attempt += 1) {
          if (isProcess(url) && isProcess(page.url())) {
            // Starting the next process before the previous session has torn down trips the app's
            // "Previous notification handler was not properly removed", so let home settle first.
            await inAppNavigate(page, config.target.startUrl, prefix);
            await navigatedTo(page, config.target.startUrl);
            await page.waitForLoadState("networkidle").catch(() => {});
            await sleep(3000);
          }
          if (!(await inAppNavigate(page, url, prefix))) break;
          await page.waitForLoadState("networkidle").catch(() => {});
          await dismissDevKeyDialog(page);
          arrived = await navigatedTo(page, url);
        }
      }
      if (arrived) break;
      if (isProcess(url) && isProcess(page.url())) {
        await page.goto(config.target.startUrl, {
          waitUntil: "domcontentloaded",
        });
        await sleep(3500);
      }
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      await dismissDevKeyDialog(page);
      break;
    }

    case "reload":
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      await dismissDevKeyDialog(page);
      break;

    case "click": {
      const { locator, point } = await pointAt(page, value, action);
      await overlay(page, ([x, y]) => window.__demo?.ripple(x, y), [
        point.x,
        point.y,
      ]);
      await locator.click({
        timeout: action.timeout ?? 15000,
        modifiers: action.modifiers ?? value?.modifiers,
        // Tooltips in this app open on hover and then swallow the click that follows.
        force: action.force ?? value?.force ?? false,
      });
      break;
    }

    case "dblclick": {
      const { locator, point } = await pointAt(page, value, action);
      await overlay(page, ([x, y]) => window.__demo?.ripple(x, y), [
        point.x,
        point.y,
      ]);
      await locator.dblclick({ timeout: action.timeout ?? 15000 });
      break;
    }

    case "rightclick": {
      const { locator, point } = await pointAt(page, value, action);
      await overlay(page, ([x, y]) => window.__demo?.ripple(x, y), [
        point.x,
        point.y,
      ]);
      await locator.click({
        button: "right",
        timeout: action.timeout ?? 15000,
      });
      break;
    }

    case "hover":
    case "moveTo":
      await pointAt(page, value, action);
      break;

    case "drag": {
      const from = action.from ?? value.from;
      const to = action.to ?? value.to;
      const { point } = await pointAt(page, from, action);
      const box = await locate(page, to).boundingBox({ timeout: 15000 });
      if (!box)
        throw new Error(`drop target has no box: ${JSON.stringify(to)}`);
      const target = {
        x: box.x + (action.edgeX ?? 6),
        y: box.y + box.height / 2,
      };
      for (let i = 1; i <= 30; i += 1) {
        const t = easeInOut(i / 30);
        const at = {
          x: point.x + (target.x - point.x) * t,
          y: point.y + (target.y - point.y) * t,
        };
        await page
          .evaluate((p) => window.__demo?.cursor(p.x, p.y), at)
          .catch(() => {});
        await sleep(22);
      }
      // These elements are HTML5 draggable, which CDP mouse events never start, so the drag
      // protocol is replayed as real DragEvents sharing one DataTransfer. Dropping just inside
      // the leading edge makes the table insert before the target.
      const source = await locate(page, from).elementHandle();
      const dest = await locate(page, to).elementHandle();
      await page.evaluate(
        ([src, dst, x]) => {
          const dt = new DataTransfer();
          const fire = (type, el, atX) => {
            const r = el.getBoundingClientRect();
            el.dispatchEvent(
              new DragEvent(type, {
                bubbles: true,
                composed: true,
                cancelable: true,
                dataTransfer: dt,
                clientX: r.left + (atX ?? r.width / 2),
                clientY: r.top + r.height / 2,
              }),
            );
          };
          fire("dragstart", src);
          fire("dragover", dst, x);
          fire("drop", dst, x);
          fire("dragend", src);
        },
        [source, dest, action.edgeX ?? 6],
      );
      page.__demoCursor = target;
      await sleep(600);
      break;
    }

    case "fill":
      await locate(page, action.target ?? value?.target ?? value).fill(
        action.text ?? value?.text ?? "",
      );
      break;

    case "type": {
      const text = action.text ?? value?.text ?? "";
      const delay = action.delay ?? value?.delay ?? 65;
      // A single-key action puts everything in `value`, and { target, text } would otherwise be
      // read by locate() as a getByText spec.
      const target = action.target ?? value?.target ?? (value?.text ? null : value);
      // Comboboxes that open their own search box on focus swallow the first keystroke, so a
      // targetless `type` lets a preceding click open the box before anything is typed.
      if (!target) {
        await page.keyboard.type(text, { delay });
        break;
      }
      const locator = locate(page, target);
      await locator.click();
      await locator.pressSequentially(text, { delay });
      break;
    }

    case "press":
      if (action.target)
        await locate(page, action.target).press(action.key ?? value);
      else await page.keyboard.press(action.key ?? value);
      break;

    case "scroll": {
      // A single-key action puts { target, by } in `value`, so reading only `action` silently
      // passes the whole object on as the delta.
      const spec = action.target ?? value?.target;
      const by =
        action.by ?? value?.by ?? (typeof value === "number" ? value : 400);
      const byX = action.byX ?? value?.byX ?? 0;
      if (spec) {
        const locator = locate(page, spec);
        await locator.evaluate(
          (el, delta) =>
            el.scrollBy({ top: delta.y, left: delta.x, behavior: "smooth" }),
          { y: by, x: byX },
        );
      } else {
        await page.mouse.wheel(byX, by);
      }
      break;
    }

    case "wait":
      await sleep(Number(value) || 500);
      break;

    case "waitFor":
      await locate(page, value).waitFor({
        state: action.state ?? "visible",
        timeout: action.timeout ?? 30000,
      });
      break;

    case "highlight": {
      const target =
        action.target ?? (typeof value === "string" ? value : value?.target);
      const label = action.label ?? value?.label;
      // The table paints its header a beat after the app reports ready, so retry briefly.
      let found = false;
      for (let attempt = 0; attempt < 12 && !found; attempt += 1) {
        found = await page.evaluate(
          ([sel, text]) => window.__demo?.highlight(sel, text),
          [String(target), label ?? ""],
        );
        if (!found) await sleep(250);
      }
      if (!found) console.warn(`   ⚠️ highlight target not found: ${target}`);
      if (action.scrim)
        await overlay(page, (on) => window.__demo?.scrim(on), true);
      break;
    }

    case "clearHighlight":
      await overlay(page, () => {
        window.__demo?.clearHighlight();
        window.__demo?.scrim(false);
      });
      break;

    case "card":
      await overlay(page, ([t, s]) => window.__demo?.card(t, s), [
        action.title ?? value ?? "",
        action.subtitle ?? "",
      ]);
      break;

    case "hideCard":
      await overlay(page, () => window.__demo?.hideCard());
      break;

    case "chapter":
      await overlay(page, (t) => window.__demo?.chapter(t), value ?? "");
      break;

    case "eval":
      await page.evaluate(new Function(`return (async () => { ${value} })()`));
      break;

    case "pvmInvoke":
      await page.evaluate(
        ([webId, target]) =>
          window.afasApp?.dev?.inspect()?.sendInvokeCommandEvent(webId, target),
        [action.webId ?? value?.webId, action.target ?? value?.target],
      );
      break;

    case "pvmSet":
      await page.evaluate(
        ([webId, target, v]) =>
          window.afasApp?.dev
            ?.inspect()
            ?.sendPropertyChangedEvent(webId, target, v),
        [
          action.webId ?? value?.webId,
          action.target ?? value?.target,
          action.newValue ?? value?.value,
        ],
      );
      break;

    default:
      throw new Error(
        `Unknown action '${action.type}'. See README for the supported list.`,
      );
  }
}

export async function runActions(ctx, actions) {
  for (const action of actions ?? []) {
    const normalised = normaliseAction(action);
    try {
      await runAction(ctx, normalised);
    } catch (error) {
      // Opruimstappen draaien op goed geluk: dat er niets te doen was is geen waarschuwing waard.
      if (normalised.optional ?? normalised.value?.optional) continue;
      const description = JSON.stringify(action).slice(0, 160);
      if (ctx.strict)
        throw new Error(`action failed ${description}: ${error.message}`);
      console.warn(
        `   ⚠️ skipped ${description}: ${error.message.split("\n")[0]}`,
      );
    }
  }
}
