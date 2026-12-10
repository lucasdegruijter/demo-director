const even = (n) => Math.max(2, Math.round(n / 2) * 2);
// ffmpeg places a picture on even pixels only, so the page has to start on one.
const onEven = (n) => Math.floor(n / 2) * 2;

/** Where everything sits in the output frame, in output pixels. */
export function computeLayout(theme, output, viewport) {
  const { width, height } = output;
  const aspect = viewport.width / viewport.height;
  const progress = theme.progress.show ? theme.progress.height : 0;

  if (!theme.frame.show) {
    const w = even(Math.min(width, height * aspect));
    const h = even(Math.min(height, w / aspect));
    const x = onEven((width - w) / 2);
    const y = onEven((height - h) / 2);
    const zone = theme.captionStyle.zone;
    return {
      width,
      height,
      scale: height / 1080,
      framed: false,
      barHeight: 0,
      radius: 0,
      content: { x, y, w, h },
      window: { x, y, w, h },
      captions: { x: 0, y: height - zone - progress, w: width, h: zone },
    };
  }

  const frame = theme.frame;
  const barHeight = frame.bar ? frame.barHeight : 0;
  const zone = theme.captions ? theme.captionStyle.zone : frame.marginTop;
  const availableH = height - frame.marginTop - zone - progress - barHeight;
  const availableW = width - 2 * frame.marginSide;
  const w = even(Math.min(availableW, availableH * aspect));
  const h = even(Math.min(availableH, w / aspect));
  const x = onEven((width - w) / 2);
  const top = onEven(frame.marginTop + (availableH - h) / 2 + barHeight) - barHeight;
  const bottom = top + barHeight + h;
  return {
    width,
    height,
    scale: height / 1080,
    framed: true,
    barHeight,
    radius: frame.radius,
    content: { x, y: top + barHeight, w, h },
    window: { x, y: top, w, h: barHeight + h },
    captions: { x: 0, y: bottom, w: width, h: height - progress - bottom },
  };
}
