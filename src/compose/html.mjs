/** Text made safe to put in HTML. */
export const esc = (text) =>
  String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** A number as two digits. */
export const two = (n) => String(n).padStart(2, "0");

/** A transparent page in the theme's type, sized so that 1rem is a hundredth of 1000 output pixels at 1080p. */
export function page(theme, css, body, script = "") {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*, *::before, *::after { box-sizing: border-box; }
html { font-size: calc(100vw / 192); }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
body { font-family: ${theme.font}; color: ${theme.ink}; -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility; }
${css}
</style></head><body>${body}${script ? `<script>${script}</script>` : ""}</body></html>`;
}

function baseFill(background) {
  const colors = background.colors ?? ["#000"];
  if (background.type === "solid" || colors.length === 1) return colors[0];
  return `linear-gradient(${background.angle ?? 135}deg, ${colors.join(", ")})`;
}

function grain(amount) {
  if (!amount) return "";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">` +
    `<filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/>` +
    `<feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1 0"/></filter>` +
    `<rect width="100%" height="100%" filter="url(#n)"/></svg>`;
  return `<div style="position:fixed;inset:0;opacity:${amount};mix-blend-mode:overlay;
    background-image:url('data:image/svg+xml,${encodeURIComponent(svg)}')"></div>`;
}

/** The opaque bottom layer of the picture. */
export function backgroundBase(theme, fill) {
  const background = theme.background;
  const vignette = theme.light.vignette
    ? `<div style="position:fixed;inset:0;background:radial-gradient(ellipse 110% 95% at 50% 42%,
        transparent 52%, rgba(0, 0, 0, ${theme.light.vignette}) 100%)"></div>`
    : "";
  return page(
    theme,
    `body { background: ${fill ?? baseFill(background)}; }`,
    fill ? "" : grain(background.grain) + vignette,
  );
}

/** The faint dot grid or line grid behind everything, `margin` larger than the frame so it can drift. */
export function backgroundTexture(theme) {
  const { texture, textureSize: size, textureOpacity } = theme.light;
  if (!texture || texture === "none") return null;
  const ink = `color-mix(in srgb, ${theme.ink} ${Math.round(textureOpacity * 100)}%, transparent)`;
  const dot = Math.max(1, size / 26).toFixed(2);
  const image =
    texture === "lines"
      ? `linear-gradient(${ink} 1px, transparent 1px), linear-gradient(90deg, ${ink} 1px, transparent 1px)`
      : `radial-gradient(circle at center, ${ink} ${dot}px, transparent ${(dot * 1.6).toFixed(2)}px)`;
  return page(
    theme,
    `body { background-image: ${image}; background-size: ${size}px ${size}px; ${texture === "lines" ? "opacity: 0.5;" : ""}
      -webkit-mask-image: radial-gradient(ellipse 80% 85% at 50% 40%, #000 45%, rgba(0, 0, 0, 0.35) 100%); }`,
    "",
  );
}

/** The colour fields of a mesh background as two transparent layers, `margin` larger than the frame. */
export function backgroundBlobs(theme, output, margin) {
  const blobs = theme.background.blobs ?? [];
  return [0, 1].map((layer) => {
    const mine = blobs.filter((_, index) => index % 2 === layer);
    if (!mine.length) return null;
    const body = mine
      .map((blob) => {
        const size = (blob.size / 100) * output.width;
        const left = margin + (blob.x / 100) * output.width - size / 2;
        const top = margin + (blob.y / 100) * output.height - size / 2;
        return `<div style="position:absolute;left:${left}px;top:${top}px;width:${size}px;height:${size}px;
          background:radial-gradient(circle closest-side, ${blob.color}, transparent)"></div>`;
      })
      .join("");
    return page(theme, "", body);
  });
}

/** The chapter number and title as they stand in the title bar. */
export const chapterLabel = (number, total, title) =>
  `<span class="num">${two(number)} / ${two(total)}</span><span class="name">${esc(title)}</span>`;

const lock = `<svg width="11" height="12" viewBox="0 0 11 12" fill="none"><rect x="1" y="5" width="9" height="6.4" rx="1.6" fill="currentColor"/><path d="M3 5V3.6a2.5 2.5 0 0 1 5 0V5" stroke="currentColor" stroke-width="1.4"/></svg>`;

/** Everything still around the recorded page; `part` asks for the "window" or the chapter "label" alone. */
export function chrome(theme, layout, { pill, secure, chapter, number, total, part }) {
  const win = layout.window;
  const label =
    theme.chip.show && chapter && part !== "window"
      ? chapterLabel(number, total, chapter)
      : "";

  if (!layout.framed) {
    const k = layout.scale;
    const bottom = (layout.height - layout.captions.y) / k + 4;
    return page(
      theme,
      `.chip { zoom: ${k}; position: fixed; left: 48px; bottom: ${bottom}px; display: flex; align-items: center; gap: 14px;
        padding: 12px 22px 12px 18px; border-radius: 999px; background: rgba(11, 22, 36, 0.9); color: #fff;
        font-size: 21px; font-weight: 550; }
      .chip .dot { width: 11px; height: 11px; border-radius: 50%; background: ${theme.accent}; }
      .chip .num { display: none; }`,
      label ? `<div class="chip"><span class="dot"></span>${label}</div>` : "",
    );
  }

  const { css, bar } = windowParts(theme, layout, { pill, secure, label });
  return page(
    theme,
    `.window { position: fixed; left: ${win.x}px; top: ${win.y}px; width: ${win.w}px; height: ${win.h}px; }
    ${css}
    ${part === "label" ? ".window { box-shadow: none; } .bar { background: none; } .dots, .pill { visibility: hidden; }" : ""}`,
    `<div class="window">${bar}</div>`,
  );
}

/** The CSS and title bar of the window, for whoever positions a `.window` element itself. */
export function windowParts(theme, layout, { pill, secure, label = "" }) {
  const frame = theme.frame;
  const { barHeight, radius } = layout;
  const dots =
    frame.dots === "mono"
      ? ["currentColor", "currentColor", "currentColor"]
      : ["#ff5f57", "#febc2e", "#28c840"];
  const css = `
    .window { border-radius: ${radius}px; box-shadow: 0 0 0 1px ${frame.border}, ${frame.shadow}; }
    .bar { position: absolute; inset: 0 0 auto 0; height: ${barHeight}px; border-radius: ${radius}px ${radius}px 0 0;
      background: ${frame.barColor}; color: ${frame.barInk}; display: grid; font-size: ${(barHeight * 0.375).toFixed(2)}px;
      grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 1.2em; }
    .dots { display: flex; gap: 0.58em; }
    .dots i { width: 0.86em; height: 0.86em; border-radius: 50%; opacity: ${frame.dots === "mono" ? 0.3 : 1}; }
    .pill { display: flex; align-items: center; gap: 0.5em; height: 1.75em; padding: 0 1.1em;
      min-width: 22em; max-width: 46em; justify-content: center; border-radius: 0.5em;
      background: color-mix(in srgb, currentColor 8%, transparent); white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; }
    .pill svg { opacity: 0.6; flex: none; width: 0.76em; height: 0.84em; }
    .chapter { justify-self: end; display: flex; align-items: center; gap: 0.8em; max-width: 100%; overflow: hidden;
      white-space: nowrap; }
    .chapter .num { font-family: ${theme.fontMono}; font-size: 0.88em; letter-spacing: 0.06em; opacity: 0.7; }
    .chapter .name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; }`;
  const bar = frame.bar
    ? `<div class="bar">
        <div class="dots">${dots.map((c) => `<i style="background:${c}"></i>`).join("")}</div>
        ${pill ? `<div class="pill">${secure ? lock : ""}<span>${esc(pill)}</span></div>` : "<div></div>"}
        <div class="chapter">${label}</div>
      </div>`
    : "";
  return { css, bar };
}

/** CSS for `.edge`, a highlight that runs once along the window's border, starting at `delayMs`. */
export function edgeGlint(theme, layout, delayMs = 0, durationMs = 1500) {
  const r = layout.radius + 1;
  return `
    .edge { position: absolute; inset: -1px; border-radius: ${r}px; padding: 1.5px; pointer-events: none;
      background: linear-gradient(100deg, transparent 20%, ${theme.light.sweepColor} 50%, transparent 80%) no-repeat;
      background-size: 55% 100%;
      -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
      -webkit-mask-composite: xor; mask-composite: exclude;
      animation: glint ${durationMs}ms cubic-bezier(0.45, 0, 0.25, 1) ${delayMs}ms both; }
    @keyframes glint { 0% { background-position: -130% 0; opacity: 0; } 12% { opacity: 1; } 88% { opacity: 1; }
      100% { background-position: 230% 0; opacity: 0; } }`;
}

/** The light that runs along the window's border when a scene starts, as a page of the window's size. */
export function windowSweep(theme, layout) {
  const win = layout.window;
  return page(
    theme,
    `.window { position: fixed; left: 2px; top: 2px; width: ${win.w}px; height: ${win.h}px; }
    ${edgeGlint(theme, layout, 120)}
    .sheen { position: absolute; inset: 0 0 auto 0; height: ${layout.barHeight}px; overflow: hidden;
      border-radius: ${layout.radius}px ${layout.radius}px 0 0; }
    .sheen i { position: absolute; inset: 0; width: 34%;
      background: linear-gradient(100deg, transparent, color-mix(in srgb, ${theme.light.sweepColor} 16%, transparent), transparent);
      animation: sheen 1500ms cubic-bezier(0.45, 0, 0.25, 1) 120ms both; }
    @keyframes sheen { from { transform: translateX(-110%); } to { transform: translateX(300%); } }`,
    `<div class="window"><div class="sheen"><i></i></div><div class="edge"></div></div>`,
  );
}

/** White where the recorded page shows, transparent where the window's corners cut it. */
export function contentMask(theme, layout) {
  const r = layout.radius;
  const corners = layout.barHeight ? `0 0 ${r}px ${r}px` : `${r}px`;
  return page(
    theme,
    `div { position: fixed; left: 0; top: 0; width: ${layout.content.w}px; height: ${layout.content.h}px;
      background: #fff; border-radius: ${corners}; }`,
    "<div></div>",
  );
}

/** One subtitle, set in the strip the layout reserves for captions; `dim` draws it as words not yet spoken. */
export function caption(theme, layout, text, { dim = false } = {}) {
  const style = theme.captionStyle;
  const zone = layout.captions;
  const plain = style.background === "transparent";
  const placement = layout.framed
    ? "align-items: center;"
    : `align-items: flex-end; padding-bottom: ${Math.round(46 * layout.scale)}px;`;
  const css = `
    .zone { position: fixed; left: ${zone.x}px; top: ${zone.y}px; width: ${zone.w}px; height: ${zone.h}px;
      display: flex; justify-content: center; ${placement} }
    .caption { max-width: ${Math.min(style.maxWidth, zone.w * 0.9)}px; padding: ${plain ? "0 1em" : "0.5em 1em"}; border-radius: ${style.radius}px;
      background: ${style.background}; box-shadow: inset 0 0 0 1px ${style.border};
      color: ${dim ? `color-mix(in srgb, ${style.color ?? theme.ink} 38%, transparent)` : (style.color ?? theme.ink)}; font-size: ${style.size}px; font-weight: ${style.weight};
      line-height: 1.3; letter-spacing: -0.008em; text-align: center; text-wrap: balance; }`;
  const fit = `
    const el = document.querySelector('.caption');
    const room = ${Math.round(zone.h - (layout.framed ? 16 : 56) * layout.scale)};
    let size = ${style.size};
    while (el.offsetHeight > room && size > 14) { size -= 1; el.style.fontSize = size + 'px'; }
    const text = document.createRange();
    text.selectNodeContents(el);
    const pad = parseFloat(getComputedStyle(el).paddingLeft) * 2;
    el.style.width = Math.ceil(text.getBoundingClientRect().width + pad) + 1 + 'px';`;
  return page(
    theme,
    css,
    `<div class="zone"><div class="caption">${captionWords(text)
      .map((word) => `<span>${esc(word)}</span>`)
      .join(" ")}</div></div>`,
    fit,
  );
}

/** The words of a subtitle, as they are set and timed. */
export const captionWords = (text) => String(text).split(/\s+/).filter(Boolean);

/** Page script: where each word of a caption sits within the caption strip. */
export const CAPTION_WORD_BOXES = `(() => {
  const zone = document.querySelector('.zone').getBoundingClientRect();
  return [...document.querySelectorAll('.caption span')].map((span) => {
    const r = span.getBoundingClientRect();
    return { x: r.left - zone.left, y: r.top - zone.top, w: r.width, h: r.height };
  });
})()`;

/** The parts of the progress bar: the track, the fill that slides over it, the gaps between chapters. */
export function progressParts(theme, output, ticks) {
  const h = theme.progress.height;
  const gap = theme.progress.segments ? theme.progress.gap : 2;
  const strip = (inner, css = "") =>
    page(
      theme,
      `.strip { position: fixed; left: 0; top: 0; width: ${output.width}px; height: ${h}px; ${css} }
       .tick { position: absolute; top: 0; width: ${gap}px; height: ${h}px; margin-left: -${gap / 2}px;
         background: ${theme.background.colors.at(-1)}; }`,
      `<div class="strip">${inner}</div>`,
    );
  return {
    track: strip("", `background: color-mix(in srgb, ${theme.ink} 14%, transparent);`),
    fill: strip("", `background: ${theme.progress.color ?? theme.accent};`),
    ticks: strip(
      ticks
        .map((at) => `<i class="tick" style="left:${(at * 100).toFixed(3)}%"></i>`)
        .join(""),
    ),
  };
}

/** Height of the strip above the progress bar that chapter labels are drawn in. */
export const progressLabelHeight = (output) => Math.round((30 * output.height) / 1080);

/** The label of one chapter, above where its segment of the progress bar starts. */
export function progressLabel(theme, output, { number, title, from, to }) {
  const k = output.height / 1080;
  const side =
    from > 0.72
      ? `right: ${((1 - to) * output.width + 14 * k).toFixed(1)}px;`
      : `left: ${(from * output.width + 14 * k).toFixed(1)}px;`;
  return page(
    theme,
    `.label { position: fixed; top: 0; ${side} height: ${progressLabelHeight(output)}px; display: flex;
      align-items: center; gap: ${10 * k}px; font-size: ${14 * k}px; font-weight: 500; letter-spacing: 0.01em;
      white-space: nowrap; color: color-mix(in srgb, ${theme.ink} 78%, transparent); }
    .label b { font-family: ${theme.fontMono}; font-weight: 500; font-size: 0.9em; letter-spacing: 0.08em;
      color: ${theme.progress.color ?? theme.accent}; }`,
    `<div class="label"><b>${two(number)}</b><span>${esc(title)}</span></div>`,
  );
}
