import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { launchBrowser, waitForApp } from "./browser.mjs";
import { locateAll, runAction, runActions } from "./actions.mjs";
import { sleep } from "./shell.mjs";

const DEFAULT_LIMIT = 150;

/** Maps the screen the app is on: every meaningful element with a scene-ready target. */
export async function inspect(config, args = {}, argv = []) {
  const options = {
    url: typeof args.url === "string" ? args.url : "start",
    actions: parseActions(args.do),
    scope: typeof args.scope === "string" ? parseTarget(args.scope) : null,
    find: typeof args.find === "string" ? args.find : null,
    checks: repeatedFlagValues(argv, "check").map(parseTarget),
    wholePage: !!args.all,
    limit: Number(args.limit) || DEFAULT_LIMIT,
    screenshot: !!args.screenshot,
    json: !!args.json,
  };

  const { browser, context, page } = await launchBrowser(config, {
    headless: !args.headed,
    capture: "none",
    shared: true,
  });
  try {
    const ctx = { page, config, adapter: page.__director.adapter, fast: true };
    await runAction(ctx, { goto: options.url });
    await waitForApp(page);

    const steps = [];
    if (options.actions.length) {
      await runActions(
        { ...ctx, report: { add: (entry) => steps.push(entry) } },
        options.actions,
      );
      await sleep(200);
    }

    const result = {
      demo: config.demo.id,
      url: page.url(),
      title: await page.title(),
      actions: steps,
      checks: [],
      ...(await inventory(page, options)),
    };
    for (const target of options.checks)
      result.checks.push(await checkTarget(page, target));
    if (options.screenshot)
      result.screenshot = await screenshot(page, config, result, options);

    console.log(
      options.json ? JSON.stringify(result, null, 2) : render(result, options),
    );
    if (steps.some((step) => /warn|error/.test(step.status)))
      process.exitCode = 1;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

function repeatedFlagValues(argv, name) {
  const values = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === `--${name}` && argv[i + 1] != null) values.push(argv[++i]);
    else if (argv[i].startsWith(`--${name}=`))
      values.push(argv[i].slice(name.length + 3));
  }
  return values;
}

function parseTarget(raw) {
  const text = String(raw).trim();
  if (!text.startsWith("{")) return text;
  const spec = parse(text);
  // A line pasted from a script may wrap the target in the long action form.
  return spec.target ?? spec;
}

function parseActions(raw) {
  if (typeof raw !== "string") return [];
  const parsed = parse(raw);
  return Array.isArray(parsed) ? parsed : [parsed];
}

async function inventory(page, options) {
  let root = null;
  if (options.scope) {
    const scoped = locateAll(page, options.scope);
    if (!(await scoped.count()))
      throw new Error(
        `--scope matches nothing: ${formatTarget(options.scope)}`,
      );
    root = await scoped.first().elementHandle();
  }
  const found = await page.evaluate(collectElements, {
    root,
    wholePage: options.wholePage,
    find: options.find,
    limit: options.limit,
  });
  await pool(found.elements, 8, (element) => resolveTargets(page, element));
  await page.evaluate(() => delete window.__demoInspect);
  return found;
}

function candidates(element) {
  const list = [];
  const name = openingWords(element.name);
  if (element.role && name) {
    list.push({ role: element.role, name });
    if (name === element.name)
      list.push({ role: element.role, name, exact: true });
  }
  if (element.label) list.push({ label: openingWords(element.label) });
  if (element.testId) list.push({ testId: element.testId });
  if (!element.role && element.text && element.text.length <= 40)
    list.push({ text: element.text, exact: true });
  return list;
}

function openingWords(name) {
  if (!name || name.length <= 60) return name;
  const cut = name.slice(0, 48);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 24)).trim();
}

async function countOutsideOverlay(page, locator) {
  const total = await locator.count();
  if (!total) return 0;
  return total - (await locator.and(page.locator("#__demo_overlay, #__demo_overlay *")).count());
}

async function probe(page, target, index) {
  const hit = await locateAll(page, target)
    .evaluateAll(
      (nodes, [i, within]) => {
        const wanted = window.__demoInspect?.[i];
        const overlay = document.getElementById("__demo_overlay");
        const inside = (node, outer) => {
          for (let n = node; n; n = n.parentElement ?? n.getRootNode().host)
            if (n === outer) return true;
          return false;
        };
        const app = nodes.filter((node) => !overlay || !inside(node, overlay));
        return {
          count: app.length,
          first:
            !!app.length &&
            (within ? inside(app[0], wanted) : app[0] === wanted),
          nth: app.indexOf(wanted),
        };
      },
      // Text matches the innermost element, which may sit inside the wanted one.
      [index, !!target.text],
    )
    .catch(() => ({ count: 0, first: false, nth: -1 }));
  return { target, ...hit };
}

async function resolveTargets(page, element) {
  const css = await probe(page, element.css, element.index);
  element.cssCount = css.count;

  const tried = [];
  for (const target of candidates(element)) {
    const hit = await probe(page, target, element.index);
    tried.push(hit);
    if (hit.count === 1 && hit.first) break;
  }
  tried.push(css);

  let best =
    tried.find((hit) => hit.count === 1 && hit.first) ??
    tried.find((hit) => hit.first);
  if (!best && css.nth > 0)
    best = {
      target: `${element.css} >> nth=${css.nth}`,
      count: 1,
      first: true,
      positional: true,
    };
  best ??= css;
  element.target = best.target;
  element.count = best.count;
  element.firstMatch = best.first;
  if (best.positional) element.positional = true;
}

async function checkTarget(page, target) {
  const result = { target, count: 0, visibleCount: 0 };
  let all;
  try {
    all = locateAll(page, target);
    result.count = await countOutsideOverlay(page, all);
  } catch (error) {
    return { ...result, error: error.message.split("\n")[0] };
  }
  if (!result.count) return result;
  result.visibleCount = await countOutsideOverlay(
    page,
    all.filter({ visible: true }),
  );
  const first = all.first();
  result.first = await first.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const id = node.id ? `#${node.id}` : "";
    return {
      element: `<${node.localName}${id}>`,
      text: (node.innerText ?? node.value ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80),
      box: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      inViewport:
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < window.innerHeight &&
        rect.left < window.innerWidth,
    };
  });
  result.first.visible = await first.isVisible();
  if (typeof target === "string") {
    const handle = await first.elementHandle();
    result.highlight = await page.evaluate(
      ([selector, node]) => {
        if (!window.__demo?.resolve) return "unavailable";
        let hit = null;
        try {
          hit = window.__demo.resolve(selector);
        } catch {}
        return !hit ? "no match" : hit === node ? "same" : "other";
      },
      [target, handle],
    );
  }
  return result;
}

async function screenshot(page, config, result, options) {
  const dir = join(config.paths.out, "inspect");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = join(dir, `${stamp}.png`);
  await page.evaluate(drawBadges, result.elements);
  try {
    await page.screenshot({ path: file, fullPage: options.wholePage });
  } finally {
    await page
      .evaluate(() => document.getElementById("__demo_inspect")?.remove())
      .catch(() => {});
  }
  return file;
}

async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length) await work(queue.shift());
    }),
  );
}

const quote = (text) =>
  text.includes('"') && !text.includes("'")
    ? `'${text}'`
    : JSON.stringify(text);

/** Written the way it would be pasted into scenes.yaml. */
export function formatTarget(target) {
  if (typeof target === "string") return quote(target);
  const pairs = Object.entries(target).map(
    ([key, value]) =>
      `${key}: ${typeof value === "string" && key !== "role" ? quote(value) : value}`,
  );
  return `{ ${pairs.join(", ")} }`;
}

const formatBox = (box) => `@${box.x},${box.y} ${box.width}x${box.height}`;

function matchNote(count, first) {
  if (count === 1 && first) return "";
  if (!count) return "  !! 0 MATCHES";
  if (count === 1) return "  !! resolves to another element";
  return first
    ? `  !! ${count} MATCHES (this is the first)`
    : `  !! ${count} MATCHES, the first is ANOTHER element`;
}

function highlightNote(element) {
  if (element.highlight === "same") return "";
  if (element.highlight === "unavailable") return "  (highlight unverified)";
  return element.highlight === "other"
    ? "  !! highlight resolves to another element"
    : "  !! highlight finds nothing";
}

function renderElement(element) {
  const head = [`[${element.index + 1}]`, element.role ?? `<${element.tag}>`];
  if (element.name) head.push(JSON.stringify(element.name.slice(0, 70)));
  if (element.text && element.text !== element.name)
    head.push(`text ${JSON.stringify(element.text.slice(0, 60))}`);
  head.push(formatBox(element.box));
  if (!element.inViewport) head.push("(off-screen)");
  if (element.covered) head.push("(covered)");
  if (element.focused) head.push("(focused)");

  const target =
    formatTarget(element.target) +
    (element.positional ? "  (positional)" : "") +
    matchNote(element.count, element.firstMatch);
  if (element.target === element.css)
    return `${head.join(" ")}\n     ${target}${highlightNote(element)}`;
  const css =
    `css ${quote(element.css)}` +
    (element.cssCount === 1 ? "" : `  !! ${element.cssCount} matches`) +
    highlightNote(element);
  return `${head.join(" ")}\n     ${target}   |   ${css}`;
}

function renderCheck(check) {
  const lines = [`check ${formatTarget(check.target)}`];
  if (check.error) return `${lines[0]}\n     !! ${check.error}`;
  if (!check.count) return `${lines[0]}\n     !! 0 MATCHES`;
  const { first } = check;
  lines.push(
    `     ${check.count === 1 ? "1 match" : `!! ${check.count} MATCHES`} (${check.visibleCount} visible)`,
    `     resolves to ${first.element}${first.text ? ` ${JSON.stringify(first.text.slice(0, 60))}` : ""} ` +
      `${formatBox(first.box)}, ${first.visible ? "visible" : "!! HIDDEN"}, ` +
      `${first.inViewport ? "in viewport" : "outside viewport"}`,
  );
  if (check.highlight && check.highlight !== "unavailable")
    lines.push(
      `     as a highlight target: ${
        {
          same: "same element",
          other: "!! another element",
          "no match": "!! no match",
        }[check.highlight]
      }`,
    );
  return lines.join("\n");
}

function render(result, options) {
  const out = [
    `${result.demo}  ${result.url}`,
    `${JSON.stringify(result.title)}  viewport ${result.viewport.width}x${result.viewport.height}` +
      `  scrolled ${result.scroll.x},${result.scroll.y}  page ${result.page.width}x${result.page.height}`,
  ];
  if (result.focus) out.push(`focus: ${result.focus}`);
  for (const step of result.actions)
    out.push(
      `do ${{ ok: "ok  ", skipped: "skip" }[step.status] ?? "FAIL"} ${step.type}${step.target ? ` ${step.target}` : ""}` +
        `${step.message ? `: ${step.message}` : ""}`,
    );
  if (result.checks.length) out.push("", ...result.checks.map(renderCheck));

  const where = [
    options.wholePage ? "on the page" : "in the viewport",
    options.scope && `inside ${formatTarget(options.scope)}`,
    options.find && `matching ${JSON.stringify(options.find)}`,
  ]
    .filter(Boolean)
    .join(", ");
  out.push("", `${result.total} elements ${where}`);
  if (result.total > result.elements.length)
    out.push(
      `showing the first ${result.elements.length}: narrow with --scope or --find, or raise --limit`,
    );
  out.push(...result.elements.map(renderElement));
  if (result.screenshot) out.push("", `screenshot: ${result.screenshot}`);
  return out.join("\n");
}

/** Runs in the page, so it can use nothing from this module. */
function drawBadges(elements) {
  const layer = document.createElement("div");
  layer.id = "__demo_inspect";
  layer.style.cssText =
    "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;";
  const placed = [];
  for (const { index, box, covered } of elements) {
    const x = box.x + window.scrollX;
    const y = box.y + window.scrollY;
    const outline = document.createElement("div");
    outline.style.cssText =
      `position:absolute;left:${x}px;top:${y}px;width:${box.width}px;height:${box.height}px;` +
      `box-sizing:border-box;border:1px ${covered ? "dashed rgba(90,90,90,.5)" : "solid rgba(214,0,110,.75)"};`;
    const badge = document.createElement("div");
    badge.textContent = String(index + 1);
    const at = { x: Math.max(x - 2, 0), y: Math.max(y - 7, 0) };
    const width = 9 + 6 * badge.textContent.length;
    // Nested elements share a corner, so shift a badge that would cover another.
    while (placed.some((p) => Math.abs(p.y - at.y) < 13 && at.x < p.x + p.width && p.x < at.x + width))
      at.x += width;
    placed.push({ ...at, width });
    badge.style.cssText =
      `position:absolute;left:${at.x}px;top:${at.y}px;` +
      `padding:0 3px;border-radius:3px;color:#000;border:1px solid #000;` +
      `background:${covered ? "#ccc;opacity:.55" : "#ffd400"};` +
      "font:700 10px/12px Menlo,Consolas,monospace;white-space:nowrap;";
    layer.append(outline, badge);
  }
  document.documentElement.appendChild(layer);
}

/** Runs in the page, so it can use nothing from this module. */
function collectElements({ root, wholePage, find, limit }) {
  const MEANINGFUL =
    "a[href],button,input:not([type=hidden]),select,textarea,summary,[role],[aria-label]," +
    "[data-testid],[contenteditable=''],[contenteditable=true],[tabindex]:not([tabindex='-1'])," +
    "h1,h2,h3,h4,h5,h6,table,nav,main,header,footer,aside,dialog";
  const NO_ROLE = new Set(["presentation", "none", "generic"]);
  const NAMED_BY_CONTENT = new Set([
    "button",
    "link",
    "heading",
    "tab",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "checkbox",
    "radio",
    "switch",
    "treeitem",
    "cell",
    "gridcell",
    "columnheader",
    "rowheader",
    "tooltip",
  ]);
  const INPUT_ROLES = {
    button: "button",
    submit: "button",
    reset: "button",
    image: "button",
    checkbox: "checkbox",
    radio: "radio",
    range: "slider",
    number: "spinbutton",
    search: "searchbox",
    text: "textbox",
    email: "textbox",
    tel: "textbox",
    url: "textbox",
  };
  const TAG_ROLES = {
    button: "button",
    textarea: "textbox",
    h1: "heading",
    h2: "heading",
    h3: "heading",
    h4: "heading",
    h5: "heading",
    h6: "heading",
    table: "table",
    nav: "navigation",
    main: "main",
    aside: "complementary",
    dialog: "dialog",
    img: "img",
    option: "option",
  };

  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const up = (node) => node.parentElement ?? node.getRootNode().host ?? null;
  const within = (inner, outer) => {
    for (let node = inner; node; node = up(node))
      if (node === outer) return true;
    return false;
  };

  const roots = [document];
  const gather = (parent, into) => {
    for (const el of parent.children) {
      if (el.id === "__demo_overlay") continue;
      into?.push(el);
      if (el.shadowRoot) {
        if (!into) roots.push(el.shadowRoot);
        gather(el.shadowRoot, into);
      }
      gather(el, into);
    }
  };
  gather(document, null);
  const ordered = root ? [root] : [];
  gather(root ?? document, ordered);

  const roleOf = (el) => {
    const explicit = el.getAttribute("role")?.trim().split(/\s+/)[0];
    if (explicit) return NO_ROLE.has(explicit) ? null : explicit;
    const tag = el.localName;
    if (tag === "a") return el.hasAttribute("href") ? "link" : null;
    if (tag === "input") {
      const role = INPUT_ROLES[el.type] ?? null;
      const textual = role === "textbox" || role === "searchbox";
      return textual && el.hasAttribute("list") ? "combobox" : role;
    }
    if (tag === "select")
      return el.multiple || el.size > 1 ? "listbox" : "combobox";
    if (tag === "header" || tag === "footer")
      return el.closest("article,aside,main,nav,section")
        ? null
        : tag === "header"
          ? "banner"
          : "contentinfo";
    return TAG_ROLES[tag] ?? null;
  };

  const referenced = (el, attribute) =>
    clean(
      (el.getAttribute(attribute) ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => el.getRootNode().getElementById?.(id)?.textContent ?? "")
        .join(" "),
    );
  const isField = (el) => /^(input|select|textarea)$/.test(el.localName);
  const labelOf = (el) =>
    referenced(el, "aria-labelledby") ||
    clean(el.getAttribute("aria-label")) ||
    (isField(el) ? clean(el.labels?.[0]?.textContent) : "");
  const contentOf = (el) =>
    clean(el.innerText) ||
    clean(
      el.querySelector("img[alt],[aria-label],svg title")?.getAttribute?.("alt") ??
        el.querySelector("[aria-label]")?.getAttribute("aria-label") ??
        el.querySelector("svg title")?.textContent,
    );
  const nameOf = (el, role) => {
    const label = labelOf(el);
    if (label) return label;
    if (el.localName === "input" && INPUT_ROLES[el.type] === "button")
      return clean(el.value) || clean(el.getAttribute("alt"));
    if (el.localName === "img") return clean(el.getAttribute("alt"));
    if (el.localName === "table")
      return clean(el.querySelector("caption")?.textContent);
    if (NAMED_BY_CONTENT.has(role)) {
      const content = contentOf(el);
      if (content) return content;
    }
    return (
      clean(el.getAttribute("title")) || clean(el.getAttribute("placeholder"))
    );
  };

  // Generated ids and classes change between builds.
  const stableId = (id) =>
    !!id && !/\d{4,}|^:|^\d|^[a-z]{1,3}([-_]?\d+)+$/i.test(id);
  const stableClass = (name) =>
    !/^(ng-|css-|sc-|jsx-|svelte-)|\d{3,}|__[a-z0-9]{5,}$/i.test(name);
  const compounds = (el) => {
    const tag = el.localName;
    const out = [];
    if (stableId(el.id)) out.push(`#${CSS.escape(el.id)}`);
    const attribute = (name, max = 60) => {
      const value = el.getAttribute(name);
      if (value && value.length <= max && !/["\\\n]/.test(value))
        out.push(`${tag}[${name}="${value}"]`);
    };
    attribute("data-testid");
    const name = el.getAttribute("name");
    const choice = el.type === "radio" || el.type === "checkbox";
    if (choice && name && el.hasAttribute("value") && !/["\\\n]/.test(name + el.value))
      out.push(`${tag}[name="${name}"][value="${el.value}"]`);
    if (isField(el)) attribute("name");
    attribute("aria-label");
    if (tag === "a") attribute("href", 48);
    const classes = [...el.classList].filter(stableClass).map(CSS.escape);
    if (classes.length > 1) out.push(`${tag}.${classes[0]}.${classes[1]}`);
    if (classes.length) out.push(`${tag}.${classes[0]}`);
    attribute("role");
    if (tag === "input") attribute("type");
    out.push(tag);
    return out;
  };

  const matchCache = new Map();
  const matches = (chain) => {
    const key = chain.join(" ");
    if (matchCache.has(key)) return matchCache.get(key);
    let found = [];
    try {
      if (chain.length === 1)
        for (const scope of roots) found.push(...scope.querySelectorAll(key));
      else found = matches([chain.at(-1)]);
      if (chain.length > 1)
        found = found.filter((el) => {
          let left = chain.length - 2;
          for (let node = up(el); node && left >= 0; node = up(node))
            if (node.matches(chain[left])) left -= 1;
          return left < 0;
        });
    } catch {
      found = [];
    }
    matchCache.set(key, found);
    return found;
  };

  const highlightHit = window.__demo?.resolve
    ? (selector) => {
        try {
          return window.__demo.resolve(selector);
        } catch {
          return null;
        }
      }
    : null;

  const cssFor = (el) => {
    const own = compounds(el);
    let unique = null;
    let fallback = null;
    const attempt = (chain) => {
      const count = matches(chain).length;
      if (count > 1 && (!fallback || count < fallback.count))
        fallback = { chain, count };
      if (count !== 1) return false;
      // Prefer a selector `highlight` can resolve too.
      if (!highlightHit || highlightHit(chain.join(" ")) === el) return true;
      unique ??= chain;
      return false;
    };
    const nth = (node) =>
      `${node.localName}:nth-of-type(${
        [...(node.parentNode?.children ?? [])]
          .filter((sibling) => sibling.localName === node.localName)
          .indexOf(node) + 1
      })`;
    own.push(nth(el));
    for (const option of own) if (attempt([option])) return option;
    const anchors = [];
    for (let node = up(el); node && anchors.length < 12; node = up(node)) {
      const [first] = compounds(node);
      const tagOnly = first === node.localName;
      if (tagOnly && !first.includes("-")) continue;
      anchors.push(first);
      if (!first.startsWith("#")) anchors.push(nth(node));
    }
    for (const anchor of anchors)
      for (const option of own)
        if (attempt([anchor, option])) return `${anchor} ${option}`;
    // Still ambiguous: hang it under the nearest unique ancestor.
    const outer = anchors.findIndex((anchor) => matches([anchor]).length === 1);
    for (const middle of anchors.slice(0, Math.max(outer, 0)).slice(0, 6))
      for (const option of own) {
        const chain = [anchors[outer], middle, option];
        if (attempt(chain)) return chain.join(" ");
      }
    return (unique ?? fallback?.chain ?? [own[0]]).join(" ");
  };

  const topAt = (x, y) => {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  };

  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement)
    active = active.shadowRoot.activeElement;
  if (active === document.body) active = null;

  const needle = find?.toLowerCase();
  const kept = [];
  let total = 0;
  for (const el of ordered) {
    const meaningful = el.matches(MEANINGFUL);
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const inViewport =
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth;
    if (!wholePage && !inViewport) continue;
    if (!meaningful) {
      // A clickable div carries no role; the pointer cursor is the only sign.
      if (getComputedStyle(el).cursor !== "pointer") continue;
      const parent = up(el);
      if (parent && getComputedStyle(parent).cursor === "pointer") continue;
    }
    if (
      el.checkVisibility &&
      !el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })
    )
      continue;

    const role = roleOf(el);
    const testId = el.getAttribute("data-testid");
    const name = nameOf(el, role);
    const container = (el.textContent ?? "").length > 400;
    const text = isField(el)
      ? /^(checkbox|radio|button|submit|reset)$/.test(el.type)
        ? ""
        : clean(el.value)
      : container
        ? ""
        : clean(el.innerText);
    if (meaningful && !role && !name && !testId && !isField(el) && !text)
      continue;
    if (
      needle &&
      ![name, text, testId, el.id, el.getAttribute("placeholder")]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    )
      continue;

    total += 1;
    if (kept.length >= limit) continue;

    const entry = {
      index: kept.length,
      tag: el.localName,
      role,
      name: name || null,
      text: text.slice(0, 120) || null,
      testId,
      label: isField(el) ? labelOf(el) || null : null,
      box: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      inViewport,
    };
    if (inViewport) {
      const line = el.getClientRects()[0] ?? rect;
      const x = Math.min(Math.max(line.x + line.width / 2, 0), window.innerWidth - 1);
      const y = Math.min(Math.max(line.y + line.height / 2, 0), window.innerHeight - 1);
      const top = topAt(x, y);
      if (top && !within(top, el) && !within(el, top)) entry.covered = true;
    }
    if (el === active) entry.focused = true;
    kept.push({ el, entry });
  }

  for (const { el, entry } of kept) {
    entry.css = cssFor(el);
    if (!highlightHit) entry.highlight = "unavailable";
    else {
      const hit = highlightHit(entry.css);
      entry.highlight = !hit ? "no match" : hit === el ? "same" : "other";
    }
  }
  window.__demoInspect = kept.map(({ el }) => el);

  const describe = (el) =>
    `<${el.localName}${el.id ? `#${el.id}` : ""}>` +
    (roleOf(el) ? ` ${roleOf(el)}` : "") +
    (nameOf(el, roleOf(el)) ? ` "${nameOf(el, roleOf(el)).slice(0, 60)}"` : "");
  const focusedEntry = kept.find(({ entry }) => entry.focused);
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scroll: { x: Math.round(window.scrollX), y: Math.round(window.scrollY) },
    page: {
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    },
    focus: !active
      ? null
      : focusedEntry
        ? `[${focusedEntry.entry.index + 1}] ${describe(active)}`
        : describe(active),
    total,
    elements: kept.map(({ entry }) => entry),
  };
}
