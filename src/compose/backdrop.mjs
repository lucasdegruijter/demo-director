import { backgroundBase, backgroundBlobs, backgroundTexture } from "./html.mjs";

/** Paints the layers of the theme's background once; every clip reuses them. */
export async function prepareBackdrop(painter, theme, output, fill) {
  const background = theme.background;
  const base = await painter.still(backgroundBase(theme, fill), { opaque: true });
  const margin = background.driftPx ?? 0;
  const layers = [];
  if (!fill && background.type === "mesh") {
    const size = {
      width: output.width + 2 * margin,
      height: output.height + 2 * margin,
    };
    for (const html of backgroundBlobs(theme, output, margin))
      if (html) layers.push(await painter.still(html, { size }));
  }
  const light = theme.light;
  const room = Math.ceil(light.driftPx + light.parallaxPx) + 2;
  const grid = fill ? null : backgroundTexture(theme);
  const texture = grid
    ? {
        file: await painter.still(grid, {
          size: { width: output.width + 2 * room, height: output.height + 2 * room },
        }),
        room,
        driftPx: light.driftPx,
      }
    : null;
  return {
    base,
    layers,
    texture,
    margin,
    animate: background.animate && margin > 0,
    periodS: background.periodS ?? 19,
  };
}

const drift = [
  (m, p) => [`-${m}+${m}*sin(2*PI*t/${p})`, `-${m}+${m}*cos(2*PI*t/${(p * 1.31).toFixed(2)})`],
  (m, p) => [`-${m}-${m}*sin(2*PI*t/${(p * 0.83).toFixed(2)}+1)`, `-${m}+${m}*sin(2*PI*t/${(p * 1.12).toFixed(2)}+2.2)`],
];

/** Adds the endless background stream to a filter graph and returns its label; `shift` moves the texture with the camera. */
export function backdropFilters(graph, backdrop, fps, shift = null) {
  const base = graph.image(backdrop.base);
  graph.filter(
    `[${base}:v]loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB),format=yuv420p[bg0]`,
  );
  let label = "bg0";
  backdrop.layers.forEach((file, index) => {
    const input = graph.image(file);
    const m = backdrop.margin;
    const [x, y] = backdrop.animate
      ? drift[index](m, backdrop.periodS)
      : [`-${m}`, `-${m}`];
    graph.filter(
      `[${label}][${input}:v]overlay=x='${x}':y='${y}'[bg${index + 1}]`,
    );
    label = `bg${index + 1}`;
  });
  if (backdrop.texture) {
    const { file, room, driftPx: d } = backdrop.texture;
    const input = graph.image(file);
    const x = `-${room}+${d}*sin(2*PI*t/41)${shift ? `+(${shift.x})` : ""}`;
    const y = `-${room}+${d}*sin(2*PI*t/29+1.3)${shift ? `+(${shift.y})` : ""}`;
    graph.filter(`[${label}][${input}:v]overlay=x='${x}':y='${y}'[bgt]`);
    label = "bgt";
  }
  return label;
}

/** Collects the inputs and filters of one ffmpeg run. */
export function createGraph(fps) {
  const inputs = [];
  const filters = [];
  let count = 0;
  return {
    image(file) {
      inputs.push("-framerate", String(fps), "-i", file);
      return count++;
    },
    input(...args) {
      inputs.push(...args);
      return count++;
    },
    filter(text) {
      filters.push(text);
    },
    args() {
      return [...inputs, "-filter_complex", filters.join(";")];
    },
  };
}
