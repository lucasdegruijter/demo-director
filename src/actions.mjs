import { sleep } from "./shell.mjs";
import { fillVars } from "./config.mjs";
import { adapterFor } from "./adapters/index.mjs";

const easeInOut = (t) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/** Accepts 'Opslaan', 'text=Opslaan', a CSS selector, or { role, name } / { text } / { css }. */
export function locateAll(page, spec) {
  if (spec == null) throw new Error("action needs a target");
  if (typeof spec === "string") return page.locator(spec);
  if (spec.role)
    return page.getByRole(spec.role, {
      name: spec.name,
      exact: spec.exact ?? false,
    });
  if (spec.text)
    return page.getByText(spec.text, { exact: spec.exact ?? false });
  if (spec.label) return page.getByLabel(spec.label);
  if (spec.testId) return page.getByTestId(spec.testId);
  if (spec.css) return page.locator(spec.css);
  throw new Error(`cannot resolve target: ${JSON.stringify(spec)}`);
}

export const locate = (page, spec) => locateAll(page, spec).first();

/**
 * Moves the pointer along an eased path instead of teleporting, and keeps the drawn cursor in sync.
 * Playwright dispatches mouse events through CDP without moving the real OS pointer, so the overlay
 * cursor is what the recording actually shows.
 */
async function glide(page, x, y, { steps = 26, settleMs = 90, fast } = {}) {
  if (fast) [steps, settleMs] = [1, 0];
  const from = page.__demoCursor ?? { x: x - 240, y: y - 160 };
  for (let i = 1; i <= steps; i += 1) {
    const t = easeInOut(i / steps);
    const at = { x: from.x + (x - from.x) * t, y: from.y + (y - from.y) * t };
    await page.mouse.move(at.x, at.y);
    await page
      .evaluate((p) => window.__demo?.cursor(p.x, p.y), at)
      .catch(() => {});
    if (!fast) await sleep(8);
  }
  page.__demoCursor = { x, y };
  if (settleMs) await sleep(settleMs);
}

async function pointAt(ctx, spec, options = {}) {
  const { page } = ctx;
  // A single-key action puts { target, ... } in `value`, so unwrap it here.
  const target = spec?.target ?? spec;
  const locator = locate(page, target);
  await locator
    .scrollIntoViewIfNeeded({ timeout: options.timeout ?? 15000 })
    .catch(() => {});
  const box = await locator.boundingBox({ timeout: options.timeout ?? 15000 });
  if (!box) throw new Error(`target has no box: ${JSON.stringify(target)}`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await glide(page, point.x, point.y, { ...options, fast: ctx.fast });
  return { locator, point };
}

const overlay = (page, fn, ...args) =>
  page.evaluate(fn, ...args).catch(() => {});

const rectOf = (box) =>
  box ? { x: box.x, y: box.y, w: box.width, h: box.height } : undefined;

const centreOf = (box) =>
  box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : {};

const focusedBox = (page) =>
  page
    .evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    })
    .catch(() => null);

const KEY_LABELS = {
  Meta: "⌘",
  Control: "Ctrl",
  ControlOrMeta: process.platform === "darwin" ? "⌘" : "Ctrl",
  Alt: process.platform === "darwin" ? "⌥" : "Alt",
  Shift: "⇧",
  Enter: "Enter ↵",
  Escape: "Esc",
  Backspace: "⌫",
  Delete: "Del",
  Tab: "Tab ⇥",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  " ": "Space",
};

function keyLabels(combo) {
  return String(combo)
    .split(/[+](?=.)/)
    .map(
      (key) => KEY_LABELS[key] ?? (key.length === 1 ? key.toUpperCase() : key),
    );
}

function wantsBadge(ctx, action, kind) {
  const own = action.badge ?? action.value?.badge;
  if (own !== undefined) return !!own;
  return ctx.config.theme?.keyBadges?.[kind] ?? kind === "press";
}

const showKeys = (page, labels, holdMs) =>
  overlay(page, ([l, ms]) => window.__demo?.keys(l, ms), [labels, holdMs]);

async function clickAt(ctx, action, value, extra = {}) {
  const { locator, point } = await pointAt(ctx, value, action);
  await overlay(ctx.page, ([x, y]) => window.__demo?.ripple(x, y), [
    point.x,
    point.y,
  ]);
  ctx.event?.("click", { ...point, ...extra });
  return locator;
}

const FAST_WAIT_MS = 50;

/** Actions that do their job without a value, so a bare `- clearHighlight` means what it says. */
const NO_VALUE_ACTIONS = new Set([
  "reload",
  "clearHighlight",
  "hideCard",
  "zoomOut",
]);

export function normaliseAction(raw) {
  if (typeof raw === "number") return { type: "wait", value: raw };
  if (typeof raw === "string") {
    if (NO_VALUE_ACTIONS.has(raw)) return { type: raw };
    // Anything else standing on its own used to become a 500ms wait, which meant a mistyped or
    // value-less action passed the dry run while doing nothing at all.
    const ms = Number(raw);
    if (Number.isFinite(ms)) return { type: "wait", value: ms };
    throw new Error(
      `'${raw}' needs a value. Write '${raw}: <target>', or if you meant a pause, a number.`,
    );
  }
  const keys = Object.keys(raw);
  // The 'type' action shares its name with the discriminator field, so only treat a string as one.
  if (typeof raw.type === "string") return raw;
  // A single-key action carries its options inside the value, so lift them where the switch reads
  // them: `{ highlight: { target, scrim: true } }` must mean the same as the long form.
  if (keys.length === 1) {
    const value = raw[keys[0]];
    const options = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return { ...options, type: keys[0], value };
  }
  return { type: keys[0], value: raw[keys[0]], ...raw };
}

export async function runAction(ctx, rawAction) {
  const { page, config } = ctx;
  const adapter = ctx.adapter ?? adapterFor(page, config);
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
        : new URL(fillVars(config, target), config.target.baseUrl).toString();
      // Give the app a chance to route client-side: a full load of a deep link is slower, and some
      // apps cannot serve one at all.
      if (await adapter.navigate(page, config, url)) break;
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      await adapter.afterLoad(page, config);
      break;
    }

    case "reload":
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle").catch(() => {});
      await adapter.afterLoad(page, config);
      break;

    case "click": {
      const locator = await clickAt(ctx, action, value);
      await locator.click({
        timeout: action.timeout ?? 15000,
        modifiers: action.modifiers ?? value?.modifiers,
        // A tooltip that opens on hover can swallow the click that follows.
        force: action.force ?? value?.force ?? false,
      });
      break;
    }

    case "dblclick": {
      const locator = await clickAt(ctx, action, value, { count: 2 });
      await locator.dblclick({ timeout: action.timeout ?? 15000 });
      break;
    }

    case "rightclick": {
      const locator = await clickAt(ctx, action, value, { button: "right" });
      await locator.click({
        button: "right",
        timeout: action.timeout ?? 15000,
      });
      break;
    }

    case "hover":
    case "moveTo":
      await pointAt(ctx, value, action);
      break;

    case "drag": {
      const from = action.from ?? value.from;
      const to = action.to ?? value.to;
      const { point } = await pointAt(ctx, from, action);
      const box = await locate(page, to).boundingBox({ timeout: 15000 });
      if (!box)
        throw new Error(`drop target has no box: ${JSON.stringify(to)}`);
      const target = {
        x: box.x + (action.edgeX ?? 6),
        y: box.y + box.height / 2,
      };
      const steps = ctx.fast ? 1 : 30;
      for (let i = 1; i <= steps; i += 1) {
        const t = easeInOut(i / steps);
        const at = {
          x: point.x + (target.x - point.x) * t,
          y: point.y + (target.y - point.y) * t,
        };
        await page
          .evaluate((p) => window.__demo?.cursor(p.x, p.y), at)
          .catch(() => {});
        if (!ctx.fast) await sleep(22);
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
      if (!ctx.fast) await sleep(600);
      break;
    }

    case "fill": {
      const locator = locate(page, action.target ?? value?.target ?? value);
      const text = action.text ?? value?.text ?? "";
      await locator.fill(text);
      if (ctx.event) {
        const box = await locator.boundingBox().catch(() => null);
        ctx.event("type", {
          ...centreOf(box),
          rect: rectOf(box),
          text,
          durationMs: 0,
        });
      }
      break;
    }

    case "type": {
      const text = action.text ?? value?.text ?? "";
      const delay = ctx.fast ? 0 : (action.delay ?? value?.delay ?? 65);
      // A single-key action puts everything in `value`, and { target, text } would otherwise be
      // read by locate() as a getByText spec.
      const target = action.target ?? value?.target ?? (value?.text ? null : value);
      // Comboboxes that open their own search box on focus swallow the first keystroke, so a
      // targetless `type` lets a preceding click open the box before anything is typed.
      const locator = target ? locate(page, target) : null;
      if (locator) await locator.click();
      if (ctx.event) {
        const box = locator
          ? await locator.boundingBox().catch(() => null)
          : await focusedBox(page);
        ctx.event("type", {
          ...centreOf(box),
          rect: rectOf(box),
          text,
          durationMs: text.length * delay,
        });
      }
      if (!wantsBadge(ctx, action, "typing")) {
        await page.keyboard.type(text, { delay });
        break;
      }
      let typed = "";
      for (const char of text) {
        await page.keyboard.type(char);
        typed += char;
        await showKeys(page, typed.slice(-32), 1400);
        if (delay) await sleep(delay);
      }
      break;
    }

    case "press": {
      const keys = action.key ?? value?.key ?? value;
      if (wantsBadge(ctx, action, "press"))
        await showKeys(page, keyLabels(keys), 1600);
      ctx.event?.("key", { keys });
      if (action.target) await locate(page, action.target).press(keys);
      else await page.keyboard.press(keys);
      break;
    }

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
        ctx.event?.("scroll", {
          by,
          byX: byX || undefined,
          rect: rectOf(await locator.boundingBox().catch(() => null)),
        });
      } else {
        // The overlay notes page scrolls itself, whatever caused them.
        await page.mouse.wheel(byX, by);
      }
      break;
    }

    case "wait":
      await sleep(
        ctx.fast
          ? Math.min(Number(value) || FAST_WAIT_MS, FAST_WAIT_MS)
          : Number(value) || 500,
      );
      break;

    case "waitFor":
      await locate(page, value?.target ?? value).waitFor({
        state: action.state ?? value?.state ?? "visible",
        timeout: action.timeout ?? value?.timeout ?? 30000,
      });
      break;

    case "highlight": {
      const target =
        action.target ?? (typeof value === "string" ? value : value?.target);
      const label = action.label ?? value?.label;
      // An app can report ready a moment before it has painted everything, so retry briefly.
      let rect = false;
      for (let attempt = 0; attempt < 12 && !rect; attempt += 1) {
        rect = await page.evaluate(
          ([sel, text, scrim]) =>
            window.__demo?.highlight(sel, text, { scrim }) ?? false,
          [String(target), label ?? "", !!action.scrim],
        );
        if (!rect) await sleep(250);
      }
      if (!rect) {
        ctx.warning = `highlight target not found: ${target}`;
        console.warn(`   ⚠️ ${ctx.warning}`);
        break;
      }
      ctx.event?.("highlight", rect);
      break;
    }

    case "clearHighlight":
      await overlay(page, () => window.__demo?.clearHighlight());
      ctx.event?.("clearHighlight");
      break;

    case "zoom": {
      const locator = locate(page, action.target ?? value);
      const timeout = action.timeout ?? 15000;
      await locator.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
      const box = await locator.boundingBox({ timeout });
      if (!box)
        throw new Error(`zoom target has no box: ${describeTarget(action)}`);
      ctx.event?.("zoom", {
        rect: rectOf(box),
        scale: action.scale,
        durationMs: action.duration,
      });
      break;
    }

    case "zoomOut":
      ctx.event?.("zoomOut");
      break;

    // The renderer draws cards and the chapter chip, so a take only notes them.
    case "card": {
      const title = String(action.title ?? value?.title ?? value ?? "");
      const subtitle = action.subtitle ?? value?.subtitle;
      if (ctx.preview)
        await overlay(page, ([t, s]) => window.__demo?.card(t, s), [
          title,
          subtitle ?? "",
        ]);
      const { type: _type, value: _value, ...extra } =
        value && typeof value === "object" ? action : {};
      ctx.event?.("card", { ...extra, title, subtitle: subtitle || undefined });
      break;
    }

    case "hideCard":
      if (ctx.preview) await overlay(page, () => window.__demo?.hideCard());
      ctx.event?.("hideCard");
      break;

    case "chapter":
      if (ctx.preview)
        await overlay(page, (t) => window.__demo?.chapter(t), value ?? "");
      ctx.event?.("chapter", { text: String(value ?? "") });
      break;

    case "eval":
      await page.evaluate(new Function(`return (async () => { ${value} })()`));
      break;

    default: {
      const extra = adapter.actions?.[action.type];
      if (!extra) {
        const own = Object.keys(adapter.actions ?? {});
        throw new Error(
          `Unknown action '${action.type}'. See docs/actions.md for the built-in verbs` +
            `${own.length ? `, plus this demo's own: ${own.join(", ")}` : ""}. ` +
            `If the tool is missing something this demo needs, add it in ` +
            `demos/${config.demo?.id ?? "<id>"}/actions.mjs — see docs/extending.md.`,
        );
      }
      // Custom verbs get the same tools the built-ins use, so they need import nothing.
      await extra(
        {
          ...ctx,
          locate: (spec) => locate(page, spec),
          point: (spec, options) => pointAt(ctx, spec, options),
          run: (a) => runAction(ctx, a),
        },
        action,
        value,
      );
    }
  }
}

/** A short, readable stand-in for whatever the action was aimed at, for the run report. */
function describeTarget(action) {
  const spec = action.target ?? action.value;
  if (spec == null) return null;
  if (typeof spec !== "object") return String(spec).slice(0, 120);
  const named =
    spec.target ?? spec.css ?? spec.text ?? spec.label ?? spec.testId;
  if (named && typeof named !== "object") return String(named).slice(0, 120);
  if (spec.role) return `role=${spec.role}[${spec.name ?? ""}]`.slice(0, 120);
  // Better an ugly selector in the report than "[object Object]", which tells nobody anything.
  return JSON.stringify(named ?? spec).slice(0, 120);
}

export async function runActions(ctx, actions) {
  for (const [index, action] of (actions ?? []).entries()) {
    const normalised = normaliseAction(action);
    const entry = {
      index,
      type: normalised.type,
      target: describeTarget(normalised),
    };
    const started = Date.now();
    ctx.warning = null;
    try {
      await runAction(ctx, normalised);
      await ctx.flush?.();
      ctx.report?.add({
        ...entry,
        status: ctx.warning ? "warn" : "ok",
        ms: Date.now() - started,
        message: ctx.warning,
      });
    } catch (error) {
      // Cleanup steps run on the off-chance: that there was nothing to do is not a warning.
      const optional = normalised.optional ?? normalised.value?.optional;
      const message = error.message.split("\n")[0];
      ctx.report?.add({
        ...entry,
        status: optional ? "skipped" : ctx.strict ? "error" : "warn",
        ms: Date.now() - started,
        message,
      });
      if (optional) continue;
      const description = JSON.stringify(action).slice(0, 160);
      if (ctx.strict)
        throw new Error(`action failed ${description}: ${error.message}`);
      console.warn(`   ⚠️ skipped ${description}: ${message}`);
    }
  }
}
