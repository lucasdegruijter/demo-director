import { CAPTION_WORD_BOXES, caption, captionWords } from "./html.mjs";

const FADE_IN = 0.24;
const FADE_OUT = 0.18;
const RAMP_FRAMES = 5;

/** When each subtitle is on screen, in ms from the first frame of the segment. */
export function captionWindows(scene, durationMs) {
  const spoken = scene.beats.filter((beat) => beat.text);
  return spoken
    .map((beat, index) => {
      const natural = beat.offsetMs + Math.max(beat.audioMs || 0, 1200) + 350;
      const next = spoken[index + 1]?.offsetMs ?? Infinity;
      return {
        text: beat.text,
        audioMs: beat.audio ? beat.audioMs || 0 : 0,
        startMs: beat.offsetMs,
        endMs: Math.min(natural, next, durationMs),
      };
    })
    .filter((window) => window.endMs - window.startMs > 500);
}

/** When each word of a line is spoken, in ms from its start: the narration's length shared out by letters. */
export function wordTimes(text, audioMs) {
  const words = captionWords(text);
  const weights = words.map((word) => word.length + (/[.,;:!?]$/.test(word) ? 3 : 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let before = 0;
  return words.map((_, index) => {
    const at = (before / total) * audioMs * 0.96;
    before += weights[index];
    return Math.round(at);
  });
}

/** Puts a still on screen from `start` to `end` seconds, fading in and out. */
export function timed(graph, fps, source, label, { start, end = null, fadeIn = true, fadeOut = true }) {
  const steps = [source];
  if (end !== null) steps.push(`trim=duration=${(end - start).toFixed(4)}`);
  steps.push("format=rgba");
  if (fadeIn) steps.push(`fade=t=in:st=0:d=${FADE_IN}:alpha=1`);
  if (fadeOut && end !== null)
    steps.push(
      `fade=t=out:st=${(end - start - FADE_OUT).toFixed(4)}:d=${FADE_OUT}:alpha=1`,
    );
  steps.push(`setpts=PTS+${start.toFixed(4)}/TB[${label}]`);
  graph.filter(steps.join(","));
}

/** A looping still as the start of a filter chain. */
export const still = (input, fps) =>
  `[${input}:v]loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB)`;

function wordRegions(boxes, zone) {
  const lines = [];
  for (const [index, box] of boxes.entries()) {
    const line = lines.find((l) => Math.abs(l.mid - (box.y + box.h / 2)) < box.h / 2);
    if (line) line.words.push({ index, ...box });
    else lines.push({ mid: box.y + box.h / 2, words: [{ index, ...box }] });
  }
  lines.sort((a, b) => a.mid - b.mid);
  const regions = [];
  lines.forEach((line, row) => {
    const top = row === 0 ? 0 : Math.round((lines[row - 1].mid + line.mid) / 2);
    const bottom = row === lines.length - 1 ? zone.h : Math.round((line.mid + lines[row + 1].mid) / 2);
    line.words.sort((a, b) => a.x - b.x);
    line.words.forEach((word, i) => {
      const previous = line.words[i - 1];
      const next = line.words[i + 1];
      const left = previous ? Math.round((previous.x + previous.w + word.x) / 2) : 0;
      const right = next ? Math.round((word.x + word.w + next.x) / 2) : zone.w;
      regions[word.index] = { x: left, y: top, w: right - left, h: bottom - top };
    });
  });
  return regions;
}

/** Overlays every subtitle on the picture, word by word when the theme asks for it; `place` adds one overlay. */
export async function addCaptions(ctx, graph, windows, headMs, place) {
  const { theme, layout, painter, fps } = ctx;
  const zone = layout.captions;
  const clip = { x: zone.x, y: zone.y, width: zone.w, height: zone.h };

  for (const [index, window] of windows.entries()) {
    const start = (headMs + window.startMs) / 1000;
    const end = (headMs + window.endMs) / 1000;
    const rise = `14*pow(1-clip((t-${start.toFixed(4)})/0.32,0,1),3)`;
    const position = `x=${zone.x}:y='${zone.y}+${rise}'`;
    const byWord = theme.captionStyle.words && window.audioMs > 0;

    const base = caption(theme, layout, window.text, { dim: byWord });
    timed(graph, fps, still(graph.image(await painter.still(base, { clip })), fps), `c${index}`, { start, end });
    place(`c${index}`, position);
    if (!byWord) continue;

    const bright = caption(theme, layout, window.text);
    const regions = wordRegions(await painter.measure(bright, CAPTION_WORD_BOXES), zone);
    const times = wordTimes(window.text, window.audioMs);
    const boxes = regions
      .map(
        (r, i) =>
          `drawbox=x=${r.x}:y=${r.y}:w=${r.w}:h=${r.h}:color=white:t=fill:enable='gte(t,${(times[i] / 1000).toFixed(3)})'`,
      )
      .join(",");
    const length = (end - start).toFixed(4);
    graph.filter(
      `color=c=black:s=${zone.w}x${zone.h}:r=${fps}:d=${length},${boxes},format=gray,` +
        `tmix=frames=${RAMP_FRAMES}[cm${index}]`,
    );
    const input = graph.image(await painter.still(bright, { clip }));
    graph.filter(`${still(input, fps)},format=rgba,split[cb${index}][cx${index}]`);
    graph.filter(`[cx${index}]alphaextract[ca${index}]`);
    graph.filter(`[ca${index}][cm${index}]blend=all_mode=multiply:shortest=1[cg${index}]`);
    graph.filter(`[cb${index}][cg${index}]alphamerge[cw${index}]`);
    timed(graph, fps, `[cw${index}]null`, `cv${index}`, { start, end });
    place(`cv${index}`, position);
  }
}
