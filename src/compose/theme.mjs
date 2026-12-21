const sans =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const mono =
  'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

const base = {
  captions: true,
  font: sans,
  fontDisplay: sans,
  fontMono: mono,
  accent: "#0a84ff",
  accent2: null,
  ink: "#f5f5f7",
  inkMuted: "rgba(245, 245, 247, 0.56)",
  background: {
    type: "mesh",
    colors: ["#1f1f21", "#101011"],
    angle: 180,
    blobs: [{ color: "rgba(255, 255, 255, 0.08)", x: 50, y: -10, size: 120 }],
    grain: 0.05,
    animate: false,
    driftPx: 90,
    periodS: 19,
  },
  frame: {
    show: true,
    radius: 12,
    bar: true,
    barHeight: 32,
    barColor: "#262628",
    barInk: "rgba(245, 245, 247, 0.6)",
    dots: "mono",
    title: "host",
    shadow: "0 36px 90px rgba(0, 0, 0, 0.42), 0 10px 28px rgba(0, 0, 0, 0.22)",
    border: "rgba(255, 255, 255, 0.1)",
    marginTop: 16,
    marginSide: 72,
  },
  zoom: {
    auto: true,
    maxScale: 1.7,
    maxUpscale: 1.35,
    pointScale: 1.45,
    minScale: 1.12,
    easeMs: 750,
    holdMs: 1600,
    mergeMs: 1500,
    padding: 70,
  },
  cards: {
    intro: true,
    chapter: true,
    outro: true,
    introMs: 6000,
    chapterMs: null,
    outroMs: 6400,
    infoMs: 5200,
    align: "left",
    background: null,
    kinetic: true,
    hero: true,
    preview: true,
    bento: true,
    tilt: 16,
    landMs: 900,
  },
  light: {
    sweep: true,
    sweepColor: "rgba(255, 255, 255, 0.9)",
    texture: "dots",
    textureOpacity: 0.1,
    textureSize: 28,
    driftPx: 14,
    parallaxPx: 26,
    vignette: 0.32,
    depth: 0.55,
    glow: 0.07,
  },
  transition: { type: "fade", durationMs: 400 },
  captionStyle: {
    size: 26,
    weight: 500,
    color: null,
    background: "transparent",
    border: "transparent",
    radius: 14,
    maxWidth: 1280,
    zone: 92,
    words: true,
  },
  chip: { show: true },
  progress: {
    show: true,
    position: "bottom",
    height: 3,
    color: null,
    segments: true,
    gap: 6,
    labels: true,
  },
  music: { file: null, volume: 0.16, duck: true, fadeMs: 1800 },
  sound: { whoosh: false, whooshVolume: 0.12, click: false, clickVolume: 0.35 },
};

const dark = {
  ink: "#f6f7ff",
  inkMuted: "rgba(226, 232, 255, 0.62)",
  frame: { border: "rgba(255, 255, 255, 0.12)" },
};

/** The built-in looks, each a partial theme laid over the defaults. */
export const presets = {
  graphite: {},

  paper: {
    accent: "#0071e3",
    ink: "#1d1d1f",
    inkMuted: "rgba(29, 29, 31, 0.56)",
    background: {
      colors: ["#f7f7f5", "#e9e9e6"],
      blobs: [{ color: "rgba(255, 255, 255, 0.85)", x: 50, y: -8, size: 110 }],
      grain: 0.03,
    },
    frame: {
      barColor: "#f6f6f4",
      barInk: "rgba(29, 29, 31, 0.6)",
      shadow:
        "0 36px 80px rgba(24, 24, 32, 0.14), 0 8px 22px rgba(24, 24, 32, 0.08)",
      border: "rgba(29, 29, 31, 0.12)",
    },
    light: {
      sweepColor: "rgba(0, 113, 227, 0.75)",
      textureOpacity: 0.13,
      vignette: 0.1,
      depth: 0.2,
      glow: 0,
    },
  },

  midnight: {
    accent: "#7aa7f0",
    ink: "#f3f5f9",
    inkMuted: "rgba(226, 232, 244, 0.58)",
    background: {
      colors: ["#1d2027", "#0c0d11"],
      angle: 160,
      blobs: [
        { color: "rgba(136, 150, 178, 0.17)", x: 14, y: 4, size: 78 },
        { color: "rgba(96, 108, 136, 0.14)", x: 90, y: 96, size: 84 },
      ],
      animate: true,
      driftPx: 60,
      periodS: 26,
    },
    frame: { barColor: "#23262d", barInk: "rgba(226, 232, 244, 0.62)" },
  },

  aurora: {
    ...dark,
    accent: "#8b7cf6",
    background: {
      colors: ["#0d0c1d", "#0a111f"],
      angle: 135,
      blobs: [
        { color: "rgba(124, 58, 237, 0.3)", x: 10, y: 6, size: 60 },
        { color: "rgba(6, 182, 212, 0.22)", x: 94, y: 94, size: 62 },
        { color: "rgba(37, 99, 235, 0.2)", x: 6, y: 98, size: 46 },
      ],
      animate: true,
    },
    frame: { ...dark.frame, barColor: "#1a1b2c", barInk: "rgba(226, 232, 255, 0.64)" },
  },

  sunset: {
    accent: "#fb923c",
    ink: "#fff8f1",
    inkMuted: "rgba(255, 233, 214, 0.62)",
    background: {
      colors: ["#1c0d12", "#221010"],
      angle: 135,
      blobs: [
        { color: "rgba(249, 115, 22, 0.28)", x: 92, y: 8, size: 60 },
        { color: "rgba(236, 72, 153, 0.2)", x: 6, y: 12, size: 52 },
        { color: "rgba(126, 34, 206, 0.2)", x: 96, y: 96, size: 54 },
      ],
      animate: true,
    },
    frame: { ...dark.frame, barColor: "#2a191c", barInk: "rgba(255, 233, 214, 0.64)" },
  },

  classic: {
    accent: "#3b82f6",
    accent2: "#9cc4ff",
    ink: "#ffffff",
    inkMuted: "rgba(255, 255, 255, 0.78)",
    background: {
      type: "solid",
      colors: ["#101826"],
      blobs: [],
      grain: 0,
    },
    frame: { show: false },
    zoom: { auto: false },
    cards: {
      intro: false,
      outro: false,
      align: "center",
      background: "#1d4f91",
      kinetic: false,
      hero: false,
      preview: false,
      bento: false,
    },
    light: { sweep: false, texture: "none", vignette: 0 },
    transition: { type: "none", durationMs: 0 },
    captionStyle: {
      weight: 450,
      background: "rgba(8, 20, 30, 0.86)",
      zone: 132,
      words: false,
    },
    progress: { show: false },
  },
};

const aliases = { mono: "graphite", "mono-light": "paper" };

function merge(target, source) {
  if (source === null || typeof source !== "object" || Array.isArray(source))
    return source;
  const out = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const current = out[key];
    out[key] =
      current && typeof current === "object" && !Array.isArray(current)
        ? merge(current, value)
        : value;
  }
  return out;
}

/** The theme a render uses: defaults, then the chosen preset, then the config's `theme`. */
export function resolveTheme(config) {
  const user = config.theme ?? {};
  const wanted = user.preset ?? "graphite";
  const name = aliases[wanted] ?? wanted;
  if (!presets[name])
    throw new Error(
      `Unknown theme preset "${name}". Available: ${Object.keys(presets).join(", ")}.`,
    );
  const theme = merge(merge(base, presets[name]), user);
  theme.preset = name;
  theme.accent2 ??= theme.accent;
  return theme;
}

const SIZES = {
  frame: ["radius", "barHeight", "marginTop", "marginSide"],
  captionStyle: ["size", "radius", "maxWidth", "zone"],
  progress: ["height", "gap"],
  background: ["driftPx"],
  light: ["textureSize", "driftPx", "parallaxPx"],
};

/** Theme sizes are written for a 1080-line picture; this fits them to another height. */
export function scaleTheme(theme, factor) {
  if (factor === 1) return theme;
  const scaled = { ...theme };
  for (const [group, keys] of Object.entries(SIZES)) {
    scaled[group] = { ...theme[group] };
    for (const key of keys)
      scaled[group][key] = Math.max(1, Math.round(theme[group][key] * factor));
  }
  return scaled;
}
