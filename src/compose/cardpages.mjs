import { edgeGlint, esc, page, two, windowParts } from "./html.mjs";

const EASE = "cubic-bezier(0.22, 0.61, 0.36, 1)";
const OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const LAND = "cubic-bezier(0.66, 0, 0.16, 1)";
const DRIFT = "cubic-bezier(0.3, 0, 0.3, 1)";

const GLYPHS = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  bolt: '<path d="M13 3L5 13.5h6L10.5 21 19 10h-6z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4-5.2 7.5-5.2s6.3 1.6 7.5 5.2"/>',
  doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5v4h4M9.5 12.5h5M9.5 16h5"/>',
  spark: '<path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5M6.2 6.2l3 3M14.8 14.8l3 3M17.8 6.2l-3 3M9.2 14.8l-3 3"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  dot: '<circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>',
};

/** The names a script can give a bullet's `icon`. */
export const GLYPH_NAMES = Object.keys(GLYPHS);

const glyph = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name] ?? GLYPHS.dot}</svg>`;

function titleSize(title, beside) {
  const length = String(title ?? "").length;
  const steps = beside
    ? [[14, 10.4], [36, 8.4], [60, 6.8], [Infinity, 5.6]]
    : [[20, 11.2], [36, 9.4], [60, 7.6], [Infinity, 6.4]];
  return steps.find(([most]) => length <= most)[1];
}

function typeCss(theme) {
  const hair = `color-mix(in srgb, ${theme.ink} 13%, transparent)`;
  return `
    :root { --hair: ${hair}; --panel: color-mix(in srgb, ${theme.ink} 5%, transparent); }
    .kicker { font-family: ${theme.fontMono}; font-size: 2rem; font-weight: 500; letter-spacing: 0.14em;
      text-transform: uppercase; color: ${theme.accent2}; animation: fade 600ms ${EASE} var(--d, 0ms) both; }
    .kicker .dim { color: ${theme.inkMuted}; }
    h1 { margin: 0; font-family: ${theme.fontDisplay}; line-height: 1.04; font-weight: 600; letter-spacing: -0.034em;
      text-wrap: balance; padding-bottom: 0.08em; }
    h1.plain { animation: reveal 800ms ${EASE} var(--d, 80ms) both; }
    .kw { display: inline-block; overflow: hidden; vertical-align: top; padding: 0.12em 0.06em 0.2em;
      margin: -0.12em -0.06em -0.2em; }
    .kw > span { display: inline-block; animation: kin 950ms ${OUT} both; }
    .sub { margin: 2.8rem 0 0; font-size: 3rem; line-height: 1.36; font-weight: 400; letter-spacing: -0.012em;
      color: ${theme.inkMuted}; max-width: 30em; text-wrap: balance; animation: rise 800ms ${OUT} var(--d, 260ms) both; }
    @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
    @keyframes rise { from { transform: translateY(1.6rem); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes reveal { from { transform: translateY(1.6rem); opacity: 0; filter: blur(0.8rem); }
      to { transform: none; opacity: 1; filter: blur(0); } }
    @keyframes kin { from { transform: translateY(108%); opacity: 0; filter: blur(0.7rem); }
      55% { opacity: 1; filter: blur(0); } to { transform: none; opacity: 1; filter: blur(0); } }
    @keyframes pop { from { transform: translateY(2.4rem) scale(0.95); opacity: 0; filter: blur(1.2rem); }
      to { transform: none; opacity: 1; filter: blur(0); } }`;
}

function heading(theme, text, delayMs, stagger = 60) {
  if (!theme.cards.kinetic)
    return { html: `<h1 class="plain" style="--d:${delayMs}ms">${esc(text)}</h1>`, endMs: delayMs + 800 };
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  return {
    html: `<h1>${words
      .map(
        (word, i) =>
          `<span class="kw"><span style="animation-delay:${Math.round(delayMs + i * stagger)}ms">${esc(word)}</span></span>`,
      )
      .join(" ")}</h1>`,
    endMs: delayMs + words.length * stagger + 950,
  };
}

function previewParts(theme, layout, preview, durationMs) {
  const { window: win, content, barHeight, radius, width, height } = layout;
  const tilt = theme.cards.tilt;
  const scale = 0.57;
  const tx = 0.735 * width - (win.x + win.w / 2);
  const ty = 0.5 * height - (win.y + win.h / 2);
  const pose = (dx, dy, s, ry, rx) =>
    `translate(${(tx + dx * layout.scale).toFixed(1)}px, ${(ty + dy * layout.scale).toFixed(1)}px) scale(${s}) rotateY(${ry}deg) rotateX(${rx}deg)`;
  const from = pose(150, 110, scale * 0.9, -tilt * 1.9, tilt * 0.75);
  const early = pose(0, 12, scale * 0.985, -tilt * 1.12, tilt * 0.4);
  const rest = pose(0, 0, scale, -tilt, tilt * 0.34);
  const flat = "translate(0px, 0px) scale(1) rotateY(0deg) rotateX(0deg)";

  const at = (ms) => `${Math.min(100, Math.max(0, (ms / durationMs) * 100)).toFixed(3)}%`;
  const landAt = preview.land ? durationMs - preview.holdMs - preview.landMs : durationMs;
  const steps = [];
  if (preview.enter) {
    const start = preview.enterMs ?? 250;
    const arrive = start + 1300;
    steps.push(
      `0%, ${at(start)} { transform: ${from}; opacity: 0; filter: blur(14px); animation-timing-function: ${OUT}; }`,
      `${at(start + 420)} { opacity: 1; filter: blur(0px); }`,
      `${at(arrive)} { transform: ${early}; opacity: 1; filter: blur(0px); animation-timing-function: ${DRIFT}; }`,
    );
  } else {
    steps.push(`0% { transform: ${rest}; }`);
  }
  if (preview.land) {
    steps.push(
      `${at(landAt)} { transform: ${rest}; animation-timing-function: ${LAND}; }`,
      `${at(landAt + preview.landMs)}, 100% { transform: ${flat}; }`,
    );
  } else {
    steps.push(`100% { transform: ${rest}; }`);
  }

  const { css: windowCss, bar } = windowParts(theme, layout, preview.bar ?? {});
  const corners = barHeight ? `0 0 ${radius}px ${radius}px` : `${radius}px`;
  const sweepAt = preview.enter ? (preview.enterMs ?? 250) + 900 : 300;
  const css = `
    .stage { position: fixed; inset: 0; perspective: ${Math.round(2300 * layout.scale)}px; perspective-origin: 50% 46%; }
    .pv { position: absolute; left: ${win.x}px; top: ${win.y}px; width: ${win.w}px; height: ${win.h}px;
      transform-origin: 50% 50%; animation: pv ${durationMs}ms linear both; }
    .pv .window { position: absolute; inset: 0; }
    ${windowCss}
    .depth { position: absolute; inset: 0; border-radius: ${radius}px;
      box-shadow: 0 ${Math.round(70 * layout.scale)}px ${Math.round(160 * layout.scale)}px rgba(0, 0, 0, ${theme.light.depth}),
        0 0 ${Math.round(180 * layout.scale)}px color-mix(in srgb, ${theme.ink} ${Math.round(theme.light.glow * 100)}%, transparent);
      animation: fade 900ms ${EASE} ${preview.enter ? 500 : 0}ms both${preview.land ? `, depth ${preview.landMs}ms ${LAND} ${landAt}ms forwards` : ""}; }
    .shot { position: absolute; left: 0; top: ${barHeight}px; width: ${content.w}px; height: ${content.h}px;
      border-radius: ${corners}; display: block; }
    .glass { position: absolute; inset: 0; border-radius: ${radius}px; overflow: hidden; }
    .glass i { position: absolute; top: -20%; bottom: -20%; left: 0; width: 46%; mix-blend-mode: difference;
      background: linear-gradient(100deg, transparent 0%, rgba(26, 26, 28, 0.9) 42%, rgba(40, 40, 44, 1) 50%, rgba(26, 26, 28, 0.9) 58%, transparent 100%);
      animation: sweep 1700ms cubic-bezier(0.45, 0, 0.25, 1) ${sweepAt}ms both; }
    ${theme.light.sweep ? edgeGlint(theme, layout, sweepAt, 1700) : ".edge { display: none; }"}
    @keyframes pv { ${steps.join("\n")} }
    @keyframes depth { to { opacity: 0; } }
    @keyframes sweep { from { transform: translateX(-120%) skewX(-8deg); } to { transform: translateX(240%) skewX(-8deg); } }`;
  const html = `<div class="stage"><div class="pv"><div class="depth"></div><div class="window">${bar}</div>
    <img class="shot" src="${preview.image}">${theme.light.sweep ? '<div class="glass"><i></i></div>' : ""}<div class="edge"></div></div></div>`;
  return { css, html, landAt };
}

function exitCss(selector, atMs, lengthMs) {
  return `${selector} { animation: leave ${Math.round(lengthMs)}ms cubic-bezier(0.5, 0, 0.75, 0.4) ${Math.round(atMs)}ms forwards; }
    @keyframes leave { to { opacity: 0; transform: translateX(-5rem); filter: blur(0.8rem); } }`;
}

/** The opening card: the title in moving type, the agenda, and the product itself floating beside it. */
export function introPage(theme, layout, model, durationMs) {
  const centred = theme.cards.align === "center";
  const items = model.items ?? [];
  const preview = model.preview && !centred ? model.preview : null;
  const beside = (items.length > 0 || preview) && !centred;
  const thumbs = preview && items.length <= 5 && items.every((item) => item.image);
  const columns = (preview ? items.length > 5 : items.length > 6) ? 2 : 1;
  const dense = items.length > 4;
  const title = heading(theme, model.title, 120);
  const listAt = Math.max(620, title.endMs - 700);

  const pv = preview ? previewParts(theme, layout, preview, durationMs) : null;
  const css = `${typeCss(theme)}
    .card { position: fixed; inset: 0; display: grid; align-items: center; padding: 0 12.5rem;
      grid-template-columns: ${preview ? "minmax(0, 76rem) 1fr" : beside ? "minmax(0, 1.12fr) minmax(0, 0.88fr)" : "1fr"};
      gap: ${preview ? 0 : 11}rem; ${centred ? "justify-items: center; text-align: center; align-content: center; gap: 5.6rem;" : ""} }
    .stack { display: flex; flex-direction: column; ${centred ? "align-items: center;" : ""} min-width: 0; }
    .kicker { margin-bottom: 3rem; }
    h1 { font-size: ${titleSize(model.title, beside)}rem; max-width: 15em; }
    .list { display: grid; column-gap: ${preview ? 3.6 : 5}rem; grid-auto-flow: column;
      grid-template-columns: repeat(${columns}, minmax(0, 1fr));
      grid-template-rows: repeat(${Math.ceil(items.length / columns)}, auto);
      ${preview ? "margin-top: 5rem;" : columns === 1 ? "box-shadow: inset 0 -1px 0 var(--hair);" : ""}
      ${centred ? "min-width: 84rem; text-align: left;" : ""} }
    .item { display: flex; align-items: ${thumbs ? "center" : "baseline"}; gap: ${thumbs ? 2 : 2.4}rem;
      padding: ${preview ? (thumbs ? "1.1rem" : "1.3rem") : dense ? "1.7rem" : "2.3rem"} 0;
      font-size: ${preview ? (columns === 2 ? 2.1 : 2.5) : columns === 2 ? 2.5 : dense ? 2.8 : 3.1}rem; font-weight: 500;
      line-height: 1.25; letter-spacing: -0.014em; ${preview ? "" : "box-shadow: inset 0 1px 0 var(--hair);"}
      animation: rise 700ms ${OUT} calc(${listAt}ms + var(--i) * 85ms) both; }
    .item .mark { flex: none; width: 2.2em; font-family: ${theme.fontMono}; font-size: 0.64em; font-weight: 500;
      letter-spacing: 0.08em; color: ${theme.inkMuted}; }
    .item img { flex: none; width: 8rem; height: 4.6rem; object-fit: cover; border-radius: 0.7rem;
      box-shadow: 0 0 0 1px var(--hair), 0 0.6rem 1.6rem rgba(0, 0, 0, 0.18); }
    .item .mark.thumbed { width: 1.6em; }
    ${pv ? pv.css : ""}
    ${pv && preview.land ? exitCss(".stack", pv.landAt - 60, preview.landMs * 0.5) : ""}`;

  const list = items.length
    ? `<div class="list">${items
        .map(
          (item, i) =>
            `<div class="item" style="--i:${i}">${thumbs ? `<img src="${item.image}">` : ""}<span class="mark${thumbs ? " thumbed" : ""}">${two(i + 1)}</span><span>${esc(item.title)}</span></div>`,
        )
        .join("")}</div>`
    : "";
  const stack = `${model.kicker ? `<div class="kicker">${model.kicker}</div>` : ""}${title.html}${
    model.subtitle ? `<p class="sub" style="--d:${Math.round(title.endMs - 760)}ms">${esc(model.subtitle)}</p>` : ""
  }`;
  return page(
    theme,
    css,
    `${pv ? pv.html : ""}<main class="card"><div class="stack">${stack}${preview ? list : ""}</div>${preview ? "" : list}</main>`,
  );
}

/** The card before a scene: its number and title, and a tilted look at what is coming that settles into the window. */
export function chapterPage(theme, layout, model, durationMs) {
  const centred = theme.cards.align === "center";
  const preview = model.preview && !centred ? model.preview : null;
  const title = heading(theme, model.title, preview ? 220 : 80);
  const pv = preview ? previewParts(theme, layout, preview, durationMs) : null;

  const css = `${typeCss(theme)}
    .card { position: fixed; inset: 0; display: grid; align-items: center; padding: 0 12.5rem;
      grid-template-columns: ${preview ? "minmax(0, 72rem) 1fr" : "1fr"};
      ${centred ? "justify-items: center; text-align: center;" : ""} }
    .stack { display: flex; flex-direction: column; ${centred ? "align-items: center;" : ""} min-width: 0; }
    .kicker { margin-bottom: 3rem; }
    .count { display: flex; align-items: baseline; gap: 1.6rem; margin: 0 0 1.2rem -0.5rem; }
    .count .big { font-family: ${theme.fontDisplay}; font-size: 17rem; line-height: 0.92; font-weight: 600;
      letter-spacing: -0.055em; font-variant-numeric: tabular-nums;
      color: color-mix(in srgb, ${theme.ink} 16%, transparent); }
    .count .of { font-family: ${theme.fontMono}; font-size: 2rem; font-weight: 500; letter-spacing: 0.14em;
      color: ${theme.inkMuted}; animation: fade 700ms ${EASE} 380ms both; }
    .rule { width: 6.4rem; height: 0.3rem; border-radius: 1rem; background: ${theme.accent2}; margin: 0 0 3.4rem;
      transform-origin: 0 50%; animation: draw 800ms ${OUT} 260ms both; }
    h1 { font-size: ${titleSize(model.title, !!preview)}rem; max-width: 15em; }
    @keyframes draw { from { transform: scaleX(0); opacity: 0; } to { transform: none; opacity: 1; } }
    ${pv ? pv.css : ""}
    ${pv ? exitCss(".stack", pv.landAt - 80, preview.landMs * 0.48) : ""}`;

  const count = preview
    ? `<div class="count"><span class="big"><span class="kw"><span style="animation-delay:40ms">${two(model.number)}</span></span></span><span class="of">/ ${two(model.total)}</span></div><div class="rule"></div>`
    : `<div class="kicker">${two(model.number)} <span class="dim">/ ${two(model.total)}</span></div>`;
  return page(
    theme,
    css,
    `${pv ? pv.html : ""}<main class="card"><div class="stack">${count}${title.html}${
      model.subtitle ? `<p class="sub" style="--d:${Math.round(title.endMs - 700)}ms">${esc(model.subtitle)}</p>` : ""
    }</div></main>`,
  );
}

const check = glyph("check");

function bentoSpans(count) {
  const tile = (c, r, wide = false, big = false) => ({ c, r, wide, big });
  switch (count) {
    case 1:
      return [tile("1 / 13", "1 / 3", true, true)];
    case 2:
      return [tile("1 / 7", "1 / 3", false, true), tile("7 / 13", "1 / 3", false, true)];
    case 3:
      return [tile("1 / 8", "1 / 3", false, true), tile("8 / 13", "1", true), tile("8 / 13", "2", true)];
    case 4:
      return [tile("1 / 7", "1 / 3", false, true), tile("7 / 13", "1", true), tile("7 / 10", "2"), tile("10 / 13", "2")];
    case 5:
      return [tile("1 / 7", "1 / 3", false, true), tile("7 / 10", "1"), tile("10 / 13", "1"), tile("7 / 10", "2"), tile("10 / 13", "2")];
    case 6:
      return [1, 5, 9, 1, 5, 9].map((c, i) => tile(`${c} / ${c + 4}`, i < 3 ? "1" : "2"));
    case 7:
      return [
        ...[1, 5, 9].map((c) => tile(`${c} / ${c + 4}`, "1")),
        ...[1, 4, 7, 10].map((c) => tile(`${c} / ${c + 3}`, "2")),
      ];
    default:
      return [1, 4, 7, 10, 1, 4, 7, 10].map((c, i) => tile(`${c} / ${c + 3}`, i < 4 ? "1" : "2"));
  }
}

/** The closing card: one tile per scene with a look at it, or a plain list when there are no pictures. */
export function outroPage(theme, layout, model) {
  const tiles = model.tiles ?? [];
  if (!tiles.length) return listPage(theme, model);
  const spans = bentoSpans(tiles.length);
  const title = heading(theme, model.title, 100);
  const tilesAt = 380;
  const closingAt = tilesAt + tiles.length * 120 + 500;
  const small = tiles.length > 5;

  const css = `${typeCss(theme)}
    .bento { position: fixed; inset: 0; display: flex; flex-direction: column; padding: 7.6rem 12.5rem 8.4rem; }
    header { display: flex; align-items: flex-end; justify-content: space-between; gap: 6rem; margin-bottom: 4.2rem; }
    .kicker { margin-bottom: 1.8rem; }
    h1 { font-size: 6.4rem; }
    .closing { margin: 0 0 0.9rem; display: flex; align-items: center; gap: 1.2rem; font-size: 2.6rem; font-weight: 500;
      letter-spacing: -0.012em; color: ${theme.ink}; text-align: right; animation: rise 800ms ${OUT} ${closingAt}ms both; }
    .closing svg { width: 1.15em; height: 1.15em; color: ${theme.accent}; flex: none; }
    .grid { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(12, minmax(0, 1fr));
      grid-template-rows: repeat(2, minmax(0, 1fr)); gap: 2.2rem; }
    .tile { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden;
      border-radius: 2.2rem; background: var(--panel); box-shadow: inset 0 0 0 1px var(--hair);
      animation: pop 1000ms ${OUT} calc(${tilesAt}ms + var(--i) * 120ms) both; }
    .tile.wide { flex-direction: row-reverse; align-items: stretch; }
    .thumb { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; margin: 1.2rem 1.2rem 0;
      border-radius: 1.2rem 1.2rem 0 0; box-shadow: 0 0 0 1px var(--hair); }
    .tile.wide .thumb { margin: 1.2rem 1.2rem 1.2rem 0; flex: 0 0 56%; border-radius: 1.2rem; }
    .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 50%;
      animation: settle 2600ms ${OUT} calc(${tilesAt}ms + var(--i) * 120ms) both; }
    .meta { flex: none; padding: ${small ? "1.8rem 2.2rem 2rem" : "2.4rem 2.8rem 2.6rem"}; min-width: 0; }
    .tile.wide .meta { flex: 1; align-self: flex-end; }
    .meta .num { display: block; margin-bottom: 0.9rem; font-family: ${theme.fontMono}; font-size: 1.6rem; font-weight: 500;
      letter-spacing: 0.12em; color: ${theme.accent2}; }
    .meta .name { display: block; font-family: ${theme.fontDisplay}; font-size: ${small ? 2.4 : 2.9}rem; font-weight: 600;
      line-height: 1.14; letter-spacing: -0.022em; text-wrap: balance; }
    .tile.big .meta .name { font-size: ${small ? 2.4 : 3.8}rem; }
    .meta .line { display: block; margin-top: 0.8rem; font-size: ${small ? 1.8 : 2.1}rem; line-height: 1.34;
      color: ${theme.inkMuted}; text-wrap: balance; }
    @keyframes settle { from { transform: scale(1.08); } to { transform: none; } }`;

  const grid = tiles
    .map((tile, i) => {
      const span = spans[i];
      return `<div class="tile${span.wide ? " wide" : ""}${span.big ? " big" : ""}" style="--i:${i};grid-column:${span.c};grid-row:${span.r}">
        ${tile.image ? `<div class="thumb"><img src="${tile.image}"${tile.focus ? ` style="object-position:${tile.focus}"` : ""}></div>` : ""}
        <div class="meta"><span class="num">${two(i + 1)}</span><span class="name">${esc(tile.title)}</span>${
          tile.line ? `<span class="line">${esc(tile.line)}</span>` : ""
        }</div></div>`;
    })
    .join("");
  return page(
    theme,
    css,
    `<main class="bento"><header><div>${model.kicker ? `<div class="kicker">${model.kicker}</div>` : ""}${title.html}</div>${
      model.closing ? `<p class="closing">${check}<span>${esc(model.closing)}</span></p>` : ""
    }</header><div class="grid">${grid}</div></main>`,
  );
}

function listPage(theme, model) {
  const centred = theme.cards.align === "center";
  const items = model.items ?? [];
  const beside = items.length > 0 && !centred;
  const columns = items.length > 6 ? 2 : 1;
  const dense = items.length > 4;
  const title = heading(theme, model.title, 80);
  const css = `${typeCss(theme)}
    .card { position: fixed; inset: 0; display: grid; align-items: center; padding: 0 12.5rem;
      grid-template-columns: ${beside ? "minmax(0, 1.12fr) minmax(0, 0.88fr)" : "1fr"};
      gap: 11rem; ${centred ? "justify-items: center; text-align: center; align-content: center; gap: 5.6rem;" : ""} }
    .stack { display: flex; flex-direction: column; ${centred ? "align-items: center;" : ""} min-width: 0; }
    .kicker { margin-bottom: 3rem; }
    h1 { font-size: ${titleSize(model.title, beside)}rem; max-width: 15em; }
    .list { display: grid; column-gap: 5rem; grid-auto-flow: column;
      grid-template-columns: repeat(${columns}, minmax(0, 1fr));
      grid-template-rows: repeat(${Math.ceil(items.length / columns)}, auto);
      ${columns === 1 ? "box-shadow: inset 0 -1px 0 var(--hair);" : ""}
      ${centred ? "min-width: 84rem; text-align: left;" : ""} }
    .item { display: flex; align-items: center; gap: 2.4rem; padding: ${dense ? "1.7rem" : "2.3rem"} 0;
      font-size: ${columns === 2 ? 2.5 : dense ? 2.8 : 3.1}rem; font-weight: 500; line-height: 1.25;
      letter-spacing: -0.014em; box-shadow: inset 0 1px 0 var(--hair);
      animation: rise 700ms ${OUT} calc(420ms + var(--i) * 90ms) both; }
    .item svg { flex: none; width: 1em; height: 1em; color: ${theme.accent}; }
    .closing { margin: 3.4rem 0 0; font-size: 2.8rem; font-weight: 500; letter-spacing: -0.012em; color: ${theme.ink};
      animation: rise 700ms ${OUT} calc(520ms + ${items.length} * 90ms) both; }`;
  const list = items.length
    ? `<div class="list">${items
        .map((item, i) => `<div class="item" style="--i:${i}">${check}<span>${esc(item)}</span></div>`)
        .join("")}</div>`
    : "";
  return page(
    theme,
    css,
    `<main class="card"><div class="stack">${model.kicker ? `<div class="kicker">${model.kicker}</div>` : ""}${title.html}${
      model.subtitle ? `<p class="sub">${esc(model.subtitle)}</p>` : ""
    }${model.closing ? `<p class="closing">${esc(model.closing)}</p>` : ""}</div>${list}</main>`,
  );
}

function parseFigure(text) {
  const match = String(text ?? "").match(/^(.*?)(\d[\d.,:]*\d|\d)(.*)$/s);
  if (!match) return null;
  const [, prefix, body, suffix] = match;
  if (body.includes(":")) {
    const parts = body.split(":").map(Number);
    return { prefix, suffix, clock: parts.length, value: parts.reduce((sum, part) => sum * 60 + part, 0) };
  }
  const grouped = /^\d{1,3}([.,]\d{3})+$/.test(body) ? body.match(/[.,]/)[0] : "";
  const plain = grouped ? body.replaceAll(grouped, "") : body;
  const point = plain.match(/[.,]/)?.[0] ?? "";
  const decimals = point ? plain.split(point)[1].length : 0;
  return { prefix, suffix, grouped, point, decimals, value: Number(plain.replace(",", ".")) };
}

const COUNTER = `
  const figures = [...document.querySelectorAll('[data-figure]')].map((el) => ({ el, ...JSON.parse(el.dataset.figure) }));
  const format = (f, v) => {
    if (f.clock) {
      const total = Math.round(v);
      const s = String(total % 60).padStart(2, '0');
      const m = Math.floor(total / 60);
      return f.clock > 2 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + s : m + ':' + s;
    }
    let text = v.toFixed(f.decimals);
    if (f.point && f.point !== '.') text = text.replace('.', f.point);
    if (f.grouped) text = text.replace(/\\B(?=(\\d{3})+(?!\\d))/g, f.grouped);
    return text;
  };
  window.__endMs = Math.max(0, ...figures.map((f) => f.at + f.ms));
  window.__tick = (ms) => {
    for (const f of figures) {
      const u = Math.min(1, Math.max(0, (ms - f.at) / f.ms));
      const eased = 1 - Math.pow(1 - u, 4);
      f.el.textContent = format(f, f.from + (f.to - f.from) * eased);
    }
  };
  window.__tick(0);`;

function statBody(theme, model, startMs) {
  const stats = model.stats.slice(0, 3);
  const size = [30, 21, 15][stats.length - 1];
  const css = `
    .stats { display: grid; grid-template-columns: repeat(${stats.length}, ${stats.length === 1 ? "auto" : "minmax(0, 1fr)"}); justify-content: start;
      column-gap: 6rem; width: 100%; margin-top: ${model.title ? 6.4 : 0}rem; }
    .stat { position: relative; min-width: 0; animation: rise 900ms ${OUT} calc(${startMs}ms + var(--i) * 160ms) both; }
    .stat + .stat { padding-left: 6rem; box-shadow: inset 1px 0 0 var(--hair); }
    .was { display: inline-flex; align-items: center; gap: 1.4rem; margin-bottom: 0.4rem; font-family: ${theme.fontDisplay};
      font-size: ${(size * 0.26).toFixed(2)}rem; font-weight: 500; letter-spacing: -0.02em; color: ${theme.inkMuted};
      font-variant-numeric: tabular-nums; }
    .was s { text-decoration-thickness: 0.07em; text-decoration-color: color-mix(in srgb, ${theme.ink} 40%, transparent); }
    .was svg { width: 0.8em; height: 0.8em; color: ${theme.accent}; }
    .value { display: flex; align-items: baseline; font-family: ${theme.fontDisplay}; font-size: ${size}rem; line-height: 0.98;
      font-weight: 600; letter-spacing: -0.05em; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .value .unit { color: ${theme.accent}; letter-spacing: -0.02em; }
    .value .unit.word { font-size: 0.34em; font-weight: 500; margin-left: 0.5em; letter-spacing: -0.02em; color: ${theme.inkMuted}; }
    .stat .label { animation: fade 700ms ${EASE} calc(${startMs + 420}ms + var(--i) * 160ms) both; margin-top: 2.6rem; font-size: ${stats.length === 3 ? 2.8 : 3.2}rem; line-height: 1.32; color: ${theme.inkMuted};
      max-width: 15em; text-wrap: balance; }`;
  const html = `<div class="stats">${stats
    .map((stat, i) => {
      const to = parseFigure(stat.value);
      const from = stat.from != null ? parseFigure(stat.from) : null;
      const at = startMs + i * 160 + 150;
      const unit = (text) =>
        text ? `<span class="unit${/^\s|\w{3,}/.test(text) ? " word" : ""}">${esc(text.trim())}</span>` : "";
      const value = to
        ? `${unit(to.prefix)}<span data-figure='${JSON.stringify({ ...to, to: to.value, from: from?.value ?? 0, at, ms: 1500 })}'>0</span>${unit(to.suffix)}`
        : esc(stat.value);
      return `<div class="stat" style="--i:${i}">${
        stat.from != null ? `<div class="was"><s>${esc(stat.from)}</s>${glyph("arrow")}</div>` : ""
      }<div class="value"><span class="kw"><span style="animation-delay:${startMs + i * 160}ms">${value}</span></span></div>${
        stat.label ? `<div class="label">${esc(stat.label)}</div>` : ""
      }</div>`;
    })
    .join("")}</div>`;
  return { css, html, script: COUNTER };
}

function bulletsBody(theme, model, startMs, cues) {
  const bullets = model.bullets;
  const dense = bullets.length > 4;
  const at = (i) => Math.round(cues?.[i] ?? startMs + i * 420);
  const css = `
    .rows { display: grid; width: 100%; max-width: 136rem; margin-top: ${model.title ? 4.6 : 0}rem; }
    .row { display: flex; align-items: center; gap: 3.4rem; padding: ${dense ? 2 : 2.8}rem 0;
      box-shadow: inset 0 -1px 0 var(--hair); animation: rowin 900ms ${OUT} both; }
    .row .icon { flex: none; display: grid; place-items: center; width: ${dense ? 6 : 7.6}rem; height: ${dense ? 6 : 7.6}rem;
      border-radius: 1.9rem; background: var(--panel); box-shadow: inset 0 0 0 1px var(--hair); color: ${theme.accent}; }
    .row .icon svg { width: 46%; height: 46%; }
    .row .icon.num { font-family: ${theme.fontMono}; font-size: 2.3rem; font-weight: 500; letter-spacing: 0.06em; }
    .row .text { font-size: ${dense ? 3.6 : 4.6}rem; font-weight: 500; line-height: 1.22; letter-spacing: -0.018em; }
    .row .note { display: block; margin-top: 0.5rem; font-size: 0.62em; font-weight: 400; letter-spacing: -0.005em;
      color: ${theme.inkMuted}; }
    .row .body { animation: dim 600ms ${EASE} both; }
    @keyframes rowin { from { transform: translateY(2.2rem); opacity: 0; filter: blur(0.8rem); }
      to { transform: none; opacity: 1; filter: blur(0); } }
    @keyframes dim { from { opacity: 1; } to { opacity: 0.46; } }`;
  const html = `<div class="rows">${bullets
    .map((bullet, i) => {
      const fades = cues && i < bullets.length - 1;
      return `<div class="row" style="animation-delay:${at(i)}ms"><div class="icon${bullet.icon ? "" : " num"}">${
        bullet.icon ? glyph(bullet.icon) : two(i + 1)
      }</div><div class="body text" style="${fades ? `animation-delay:${at(i + 1)}ms` : "animation:none"}">${esc(bullet.text)}${
        bullet.note ? `<span class="note">${esc(bullet.note)}</span>` : ""
      }</div></div>`;
    })
    .join("")}</div>`;
  return { css, html };
}

function quoteBody(theme, model, startMs) {
  const words = String(model.quote).split(/\s+/).filter(Boolean);
  const size = model.quote.length > 150 ? 5.4 : model.quote.length > 80 ? 7 : 8.6;
  const byAt = startMs + 200 + words.length * 45 + 500;
  const css = `
    .mark { height: 9rem; margin-bottom: 3rem; font-family: Georgia, "Times New Roman", serif; font-size: 26rem; line-height: 1;
      color: ${theme.accent}; animation: rise 900ms ${OUT} ${startMs}ms both; }
    blockquote { margin: 0; max-width: 20em; font-family: ${theme.fontDisplay}; font-size: ${size}rem; line-height: 1.16;
      font-weight: 500; letter-spacing: -0.028em; text-wrap: balance; }
    .by { display: flex; align-items: center; gap: 2rem; margin-top: 5.6rem; font-size: 3rem; font-weight: 500;
      animation: rise 900ms ${OUT} ${byAt}ms both; }
    .by::before { content: ""; width: 5rem; height: 1px; background: color-mix(in srgb, ${theme.ink} 40%, transparent); }
    .by .role { font-weight: 400; color: ${theme.inkMuted}; }`;
  const html = `<div class="mark">&ldquo;</div><blockquote>${words
    .map(
      (word, i) =>
        `<span class="kw"><span style="animation-delay:${startMs + 200 + i * 45}ms">${esc(word)}</span></span>`,
    )
    .join(" ")}</blockquote>${
    model.by ? `<div class="by"><span>${esc(model.by)}</span>${model.role ? `<span class="role">${esc(model.role)}</span>` : ""}</div>` : ""
  }`;
  return { css, html };
}

function compareBody(theme, model, startMs, cues) {
  const sides = [
    { ...model.before, tone: "before", icon: "minus", label: model.before.label ?? "Before" },
    { ...model.after, tone: "after", icon: "check", label: model.after.label ?? "After" },
  ];
  const at = [Math.round(cues?.[0] ?? startMs), Math.round(cues?.[1] ?? startMs + 900)];
  const css = `
    .pair { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: stretch; gap: 3rem;
      margin-top: ${model.title ? 4.6 : 0}rem; width: 100%; }
    .side { position: relative; padding: 5rem 5.4rem 5.4rem; border-radius: 3rem; background: var(--panel);
      box-shadow: inset 0 0 0 1px var(--hair); animation: pop 1000ms ${OUT} both; }
    .side.before { color: color-mix(in srgb, ${theme.ink} 62%, transparent); }
    .side.after { background: color-mix(in srgb, ${theme.ink} 8%, transparent);
      box-shadow: inset 0 0 0 1.5px color-mix(in srgb, ${theme.accent} 70%, transparent), 0 3rem 8rem rgba(0, 0, 0, 0.18); }
    .side .tag { font-family: ${theme.fontMono}; font-size: 2rem; font-weight: 500; letter-spacing: 0.14em;
      text-transform: uppercase; color: ${theme.inkMuted}; }
    .side.after .tag { color: ${theme.accent}; }
    .side .value { margin-top: 2.2rem; font-family: ${theme.fontDisplay}; font-size: 13rem; line-height: 1; font-weight: 600;
      letter-spacing: -0.045em; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .side .head { margin-top: 2.4rem; font-family: ${theme.fontDisplay}; font-size: 4.2rem; font-weight: 600; line-height: 1.16;
      letter-spacing: -0.024em; text-wrap: balance; }
    .side ul { list-style: none; margin: 3.4rem 0 0; padding: 0; display: grid; gap: 1.8rem; }
    .side li { display: flex; align-items: flex-start; gap: 1.8rem; font-size: 3rem; line-height: 1.3; letter-spacing: -0.01em;
      animation: rise 800ms ${OUT} both; }
    .side li svg { flex: none; width: 1.1em; height: 1.1em; margin-top: 0.1em; opacity: 0.6; }
    .side.after li svg { color: ${theme.accent}; opacity: 1; }
    .via { align-self: center; display: grid; place-items: center; width: 7.6rem; height: 7.6rem; border-radius: 50%;
      background: var(--panel); box-shadow: inset 0 0 0 1px var(--hair); color: ${theme.ink};
      animation: pop 800ms ${OUT} ${at[1] - 200}ms both; }
    .via svg { width: 42%; height: 42%; }`;
  const side = (s, i) => {
    const figure = s.value != null ? parseFigure(s.value) : null;
    const from = i === 1 && model.before.value != null ? parseFigure(model.before.value) : null;
    const value = figure
      ? `${esc(figure.prefix)}<span data-figure='${JSON.stringify({
          ...figure,
          to: figure.value,
          from: from && !!from.clock === !!figure.clock ? from.value : i === 1 ? 0 : figure.value,
          at: at[i] + 200,
          ms: 1400,
        })}'>0</span>${esc(figure.suffix)}`
      : esc(s.value);
    return `<div class="side ${s.tone}" style="animation-delay:${at[i]}ms"><div class="tag">${esc(s.label)}</div>${
      s.value != null ? `<div class="value">${value}</div>` : ""
    }${s.title ? `<div class="head">${esc(s.title)}</div>` : ""}${
      s.items?.length
        ? `<ul>${s.items.map((item, n) => `<li style="animation-delay:${at[i] + 260 + n * 110}ms">${glyph(s.icon)}<span>${esc(item)}</span></li>`).join("")}</ul>`
        : ""
    }</div>`;
  };
  return {
    css,
    html: `<div class="pair">${side(sides[0], 0)}<div class="via">${glyph("arrow")}</div>${side(sides[1], 1)}</div>`,
    script: COUNTER,
  };
}

/** An information card: `stat`, `bullets`, `quote`, `compare` or a plain `title`, clear of the caption strip. */
export function infoPage(theme, layout, model, { startMs = 0, cues = null } = {}) {
  const bottom = theme.captions && layout.framed ? layout.height - layout.captions.y : 0;
  const title = model.title ? heading(theme, model.title, startMs + 60) : null;
  const bodyAt = title ? Math.max(startMs + 380, title.endMs - 760) : startMs + 80;
  const lone = model.kind === "title";
  const body =
    model.kind === "stat"
      ? statBody(theme, model, bodyAt)
      : model.kind === "bullets"
        ? bulletsBody(theme, model, bodyAt, cues)
        : model.kind === "quote"
          ? quoteBody(theme, model, bodyAt)
          : model.kind === "compare"
            ? compareBody(theme, model, bodyAt, cues)
            : { css: "", html: "" };
  const css = `${typeCss(theme)}
    .info { position: fixed; inset: 0 0 ${bottom}px 0; display: flex; flex-direction: column; justify-content: center;
      align-items: flex-start; padding: ${bottom ? 5 : 0}rem 12.5rem 0; }
    .kicker { margin-bottom: 3rem; --d: ${startMs}ms; }
    h1 { font-size: ${lone ? titleSize(model.title, false) : model.kind === "quote" ? 3.2 : 6.6}rem; max-width: ${lone ? 15 : 22}em;
      ${model.kind === "quote" ? `font-weight: 500; letter-spacing: -0.01em; color: ${theme.inkMuted}; margin-bottom: 3rem;` : ""} }
    .sub { --d: ${Math.round((title?.endMs ?? startMs + 700) - 700)}ms; ${lone ? "" : "margin-top: 1.8rem; font-size: 2.8rem;"} }
    ${body.css}`;
  return page(
    theme,
    css,
    `<main class="info">${model.kicker ? `<div class="kicker">${esc(model.kicker)}</div>` : ""}${title?.html ?? ""}${
      model.subtitle ? `<p class="sub">${esc(model.subtitle)}</p>` : ""
    }${body.html}</main>`,
    body.script ?? "",
  );
}
