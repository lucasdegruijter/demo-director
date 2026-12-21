const LABEL_ROOM = 44;
const MIN_PAN_MS = 300;

const union = (a, b) => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
};

const centre = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

const sameRect = (a, b) =>
  Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1;

function cropAround(viewport, scale, at) {
  const w = viewport.width / scale;
  const h = viewport.height / scale;
  return {
    x: Math.min(Math.max(0, at.x - w / 2), viewport.width - w),
    y: Math.min(Math.max(0, at.y - h / 2), viewport.height - h),
    w,
    h,
    scale,
  };
}

function cropFor(viewport, zoom, box, cap) {
  const top = box.labelled ? LABEL_ROOM : 0;
  const needW = box.w + 2 * zoom.padding;
  const needH = box.h + 2 * zoom.padding + top;
  const scale = Math.min(
    cap,
    viewport.width / needW,
    viewport.height / needH,
  );
  if (scale < zoom.minScale) return null;
  const at = centre(box);
  return cropAround(viewport, scale, { x: at.x, y: at.y - top / 2 });
}

function explicitCrop(viewport, zoom, event) {
  const box = event.rect ?? {
    x: event.x ?? viewport.width / 2,
    y: event.y ?? viewport.height / 2,
    w: 0,
    h: 0,
  };
  const room = zoom.padding / 2;
  const fit = Math.min(
    3,
    viewport.width / (box.w + 2 * room),
    viewport.height / (box.h + 2 * room),
  );
  const scale = Math.min(6, Math.max(1, event.scale ?? fit));
  return cropAround(viewport, scale, centre(box));
}

const highlightBox = (event) =>
  event.labelRect
    ? union(event.rect, event.labelRect)
    : { ...event.rect, labelled: !!event.label };

const pageScrolls = (scene) =>
  (scene.events ?? [])
    .filter((event) => event.type === "scroll" && !event.rect)
    .map((event) => ({ start: event.t, end: event.t + (event.durationMs ?? 0) }));

function collectFocuses(scene, viewport, zoom, durationMs) {
  const events = scene.events ?? [];
  const scrolls = pageScrolls(scene);
  const beatStarts = (scene.beats ?? []).map((b) => b.offsetMs);
  const beatEnd = (t) => beatStarts.find((start) => start > t) ?? durationMs;
  const focuses = [];
  const cuts = [];

  events.forEach((event, index) => {
    const later = events.slice(index + 1);
    switch (event.type) {
      case "click":
        if (!zoom.auto) break;
        focuses.push({
          start: event.t,
          end: event.t + zoom.holdMs,
          box: { x: event.x, y: event.y, w: 0, h: 0 },
          cap: zoom.pointScale,
        });
        break;
      case "type": {
        if (!zoom.auto) break;
        const typing = event.durationMs ?? (event.text?.length ?? 0) * 90;
        focuses.push({
          start: event.t,
          end: event.t + typing + zoom.holdMs,
          box: event.rect ?? { x: event.x, y: event.y, w: 0, h: 0 },
          cap: event.rect ? zoom.maxScale : zoom.pointScale,
        });
        break;
      }
      case "highlight": {
        if (!zoom.auto || !event.rect || event.moved) break;
        const over = later.findIndex(
          (e) => e.type === "clearHighlight" || (e.type === "highlight" && !e.moved),
        );
        const end = Math.min(later[over]?.t ?? Infinity, beatEnd(event.t));
        const places = [
          event,
          ...later
            .slice(0, over < 0 ? later.length : over)
            .filter((e) => e.type === "highlight" && e.rect && e.t < end),
        ];
        places.forEach((place, i) => {
          const until = places[i + 1]?.t ?? end;
          const focus = {
            start: place.t,
            end: until,
            box: highlightBox(place),
            cap: zoom.maxScale,
            pinnedUntil: until,
            sticky: true,
          };
          if (i > 0) {
            const scroll = scrolls.findLast(
              (s) => s.start <= place.t && s.start >= places[i - 1].t,
            );
            focus.follows = true;
            focus.panAt = scroll?.start ?? place.t - MIN_PAN_MS;
            focus.panMs = Math.max(MIN_PAN_MS, scroll ? scroll.end - scroll.start : 0);
          }
          focuses.push(focus);
        });
        break;
      }
      case "key": {
        const last = focuses.at(-1);
        if (last && !last.explicit && event.t <= last.end + zoom.mergeMs)
          last.end = Math.max(last.end, event.t + zoom.holdMs);
        break;
      }
      case "zoom": {
        const out = later.find((e) => e.type === "zoomOut");
        const end = event.durationMs
          ? event.t + event.durationMs
          : Math.min(out?.t ?? Infinity, beatEnd(event.t));
        focuses.push({
          start: event.t,
          end,
          explicit: true,
          crop: explicitCrop(viewport, zoom, event),
        });
        break;
      }
      case "zoomOut":
        cuts.push(event.t);
        break;
      case "scroll":
        if (!event.rect) cuts.push(event.t);
        break;
    }
  });

  const explicit = focuses.filter((f) => f.explicit);
  for (const focus of explicit) {
    const cut = cuts.find((t) => t > focus.start && t < focus.end);
    if (cut !== undefined) focus.end = cut;
  }

  const automatic = [];
  for (const focus of focuses) {
    if (focus.explicit) continue;
    const cut = cuts.find((t) => t >= focus.start && t < focus.end);
    if (cut !== undefined && !focus.sticky) focus.end = cut;
    for (const ex of explicit)
      if (focus.start < ex.start && focus.end > ex.start) focus.end = ex.start;
    const hidden = explicit.some(
      (ex) => focus.start >= ex.start && focus.start < ex.end,
    );
    if (!hidden && focus.end > focus.start) automatic.push(focus);
  }

  return [...explicit, ...automatic]
    .map((f) => ({ ...f, end: Math.min(f.end, durationMs) }))
    .filter((f) => f.end > f.start)
    .sort((a, b) => a.start - b.start);
}

function groupFocuses(focuses, viewport, zoom) {
  const groups = [];
  for (const focus of focuses) {
    const group = groups.at(-1);
    if (focus.explicit) {
      groups.push({ ...focus });
      continue;
    }
    const crop = cropFor(viewport, zoom, focus.box, focus.cap);
    const fresh = { ...focus, crop };
    if (group && !group.explicit && focus.follows) {
      group.end = Math.min(group.end, focus.start);
      groups.push(fresh);
      continue;
    }
    if (!group || group.explicit || focus.start - group.end > zoom.mergeMs) {
      groups.push(fresh);
      continue;
    }

    const box = union(group.box, focus.box);
    box.labelled = group.box.labelled || focus.box.labelled;
    const cap = Math.max(group.cap, focus.cap);
    const merged = cropFor(viewport, zoom, box, cap);
    const loosest = Math.min(group.crop?.scale ?? 1, crop?.scale ?? 1);
    const worthIt =
      merged && merged.scale >= Math.max(zoom.minScale, loosest * 0.85);
    // A highlight that is still up has to stay in the picture, whatever else happens.
    const mustShowBoth = focus.start < (group.pinnedUntil ?? -1);

    if (worthIt || mustShowBoth) {
      group.box = box;
      group.cap = cap;
      group.crop = merged;
      group.end = Math.max(group.end, focus.end);
      group.pinnedUntil = Math.max(group.pinnedUntil ?? -1, fresh.pinnedUntil ?? -1);
    } else {
      group.end = Math.min(group.end, focus.start);
      groups.push(fresh);
    }
  }
  return groups;
}

/** The camera for one scene: eased moves between crops of the page, holding still in between. */
export function cameraPath(scene, viewport, zoom, durationMs) {
  const full = { x: 0, y: 0, w: viewport.width };
  const groups = groupFocuses(
    collectFocuses(scene, viewport, zoom, durationMs),
    viewport,
    zoom,
  );
  const ease = zoom.easeMs;
  const scrolls = pageScrolls(scene);
  const moves = [];
  let state = full;
  let free = 0;

  const moveTo = (at, crop, length = ease) => {
    const to = crop ? { x: crop.x, y: crop.y, w: crop.w } : full;
    if (sameRect(state, to)) return;
    const t0 = Math.max(free, at);
    moves.push({ t0, t1: t0 + length, from: state, to });
    state = to;
    free = t0 + length;
  };

  // Arrive before something happens, but never move in while the page is still scrolling.
  const arrival = (group) => {
    if (group.explicit) return group.start;
    if (group.follows) return group.panAt;
    const scroll = scrolls.findLast((s) => s.start <= group.start);
    return Math.max(group.start - ease, scroll?.end ?? 0);
  };

  // A highlight is not left while it is up, and nothing is left early just to zoom out.
  const departure = (group, previous) => {
    const at = arrival(group);
    if (!previous || group.explicit || group.follows) return at;
    const held = group.crop ? (previous.pinnedUntil ?? 0) : previous.end;
    return Math.max(at, Math.min(held, group.start));
  };

  groups.forEach((group, index) => {
    moveTo(departure(group, groups[index - 1]), group.crop, group.follows ? group.panMs : ease);
    const next = groups[index + 1];
    // Be back out by the time the page scrolls, rather than pulling back across the jump.
    const scroll = scrolls.find(
      (s) => s.start >= group.start && s.start < group.end + ease,
    );
    const leaveAt = Math.max(
      free,
      scroll ? Math.min(group.end, scroll.start - ease) : group.end,
    );
    const nextMove = next ? departure(next, group) : Infinity;
    if (nextMove - leaveAt >= ease + 250) moveTo(leaveAt, null);
  });

  for (const move of moves.slice().reverse()) {
    if (move.t1 <= durationMs) break;
    const length = move.t1 - move.t0;
    move.t1 = durationMs;
    move.t0 = Math.max(0, durationMs - length);
  }
  for (let i = 1; i < moves.length; i += 1)
    if (moves[i].t0 < moves[i - 1].t1)
      moves[i - 1].t1 = Math.max(moves[i - 1].t0 + 1, moves[i].t0);

  return { full, moves };
}

const num = (n) => Number(n.toFixed(4)).toString();

function easedExpression(initial, moves, key, time) {
  const terms = moves
    .map((move) => {
      const delta = move.to[key] - move.from[key];
      if (Math.abs(delta) < 0.01) return null;
      const start = num(move.t0 / 1000);
      const length = num(Math.max(0.001, (move.t1 - move.t0) / 1000));
      return (
        `${num(delta)}*(0*st(0,clip((${time}-${start})/${length},0,1))` +
        `+ld(0)*ld(0)*ld(0)*(ld(0)*(ld(0)*6-15)+10))`
      );
    })
    .filter(Boolean);
  return [num(initial), ...terms].join("+").replaceAll("+-", "-");
}

/** The ffmpeg filter that plays the camera path over a segment, delivering frames of `size`. */
export function cameraFilter(path, viewport, size, fps, sourceWidth = Infinity) {
  if (!path.moves.length) return `scale=${size.w}:${size.h}:flags=lanczos`;
  // zoompan cuts on whole pixels of its input: enlarge a small capture first, or slow moves judder.
  const finer = sourceWidth < 2 * size.w ? "scale=iw*2:ih*2:flags=bicubic," : "";
  const w = easedExpression(path.full.w, path.moves, "w", "it");
  const x = easedExpression(path.full.x, path.moves, "x", "it");
  const y = easedExpression(path.full.y, path.moves, "y", "it");
  return (
    `${finer}format=yuv444p,zoompan=z='${num(viewport.width)}/(${w})'` +
    `:x='(${x})*iw/${num(viewport.width)}'` +
    `:y='(${y})*ih/${num(viewport.height)}'` +
    `:d=1:s=${size.w}x${size.h}:fps=${fps}`
  );
}

/** How far the backdrop slides against the camera, as overlay expressions in `t`; the scene starts at `headS`. */
export function cameraShift(path, viewport, px, headS) {
  if (!path.moves.length || !px) return null;
  const time = `(t-${num(headS)})`;
  const w = easedExpression(path.full.w, path.moves, "w", time);
  const x = easedExpression(path.full.x, path.moves, "x", time);
  const y = easedExpression(path.full.y, path.moves, "y", time);
  const k = num((2.2 * px) / viewport.width);
  return {
    x: `-${k}*((${x})+(${w})/2-${num(viewport.width / 2)})`,
    y: `-${k}*((${y})+(${w})*${num(viewport.height / viewport.width / 2)}-${num(viewport.height / 2)})`,
  };
}
