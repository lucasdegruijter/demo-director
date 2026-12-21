/** The script injected into every page; `origins` keeps it off other hosts, such as a login page. */
export function overlaySource(theme, origins = []) {
  return `(() => {
  if (window.__demo) return;
  const ORIGINS = ${JSON.stringify(origins)};
  if (ORIGINS.length && !ORIGINS.includes(location.origin)) return;
  const THEME = ${JSON.stringify(theme)};
  const state = { root: null, shadow: null };
  const hl = { target: null, key: '', raf: 0, scrim: false, spot: null, label: '', labelRect: null, moved: 0 };
  const pageEvents = [];
  const scrolling = { burst: null, timer: 0, x: window.scrollX, y: window.scrollY };

  window.addEventListener('scroll', (event) => {
    if (event.target !== document) return;
    const now = Date.now();
    if (!scrolling.burst) scrolling.burst = { at: now, x: scrolling.x, y: scrolling.y };
    const burst = scrolling.burst;
    burst.last = now;
    scrolling.x = window.scrollX;
    scrolling.y = window.scrollY;
    clearTimeout(scrolling.timer);
    scrolling.timer = setTimeout(() => {
      scrolling.burst = null;
      const by = Math.round(window.scrollY - burst.y);
      const byX = Math.round(window.scrollX - burst.x);
      if (by || byX) pageEvents.push({ at: burst.at, type: 'scroll', by, byX: byX || undefined, durationMs: burst.last - burst.at });
    }, 140);
  }, true);

  function ready(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  function mount() {
    if (state.root && state.root.isConnected) return state.shadow;
    const host = document.createElement('div');
    host.id = '__demo_overlay';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    const shadow = host.attachShadow({ mode: 'open' });
    const css = \`
      :host, * { box-sizing: border-box; }
      .layer { position: fixed; inset: 0; pointer-events: none; font-family: var(--font);
        --tint: color-mix(in srgb, var(--accent) 30%, transparent);
        --glow: color-mix(in srgb, var(--accent) 65%, transparent);
        --glass: rgba(22, 22, 24, .92); --hair: rgba(255, 255, 255, .14); }

      .card { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center;
        justify-content: center; gap: 18px; background: var(--card); color: #fff;
        opacity: 0; transition: opacity .45s ease; }
      .card.show { opacity: 1; }
      /* The host page's line-height is inherited into the shadow root; without an explicit one a
         wrapping title draws its lines on top of each other. */
      .card h1 { margin: 0; font-size: 54px; line-height: 1.18; font-weight: 650; letter-spacing: -.02em;
        text-align: center; max-width: 74%; text-wrap: balance; }
      .card h2 { margin: 0; font-size: 26px; line-height: 1.35; font-weight: 400; opacity: .78; text-align: center; max-width: 70%; }
      .card h2:empty { display: none; }

      .chapter { position: fixed; left: 48px; bottom: 132px; display: flex; align-items: center; gap: 12px;
        padding: 11px 20px 11px 16px; border-radius: 999px; background: var(--glass); color: #fff;
        border: 1px solid var(--hair); font-size: 20px; line-height: 1.2; font-weight: 550;
        backdrop-filter: blur(10px); opacity: 0; transform: translateY(12px);
        transition: opacity .35s ease, transform .35s ease; }
      .chapter.show { opacity: 1; transform: none; }
      .chapter .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
      .caption { position: fixed; left: 50%; bottom: 46px; transform: translate(-50%, 10px); max-width: 76%;
        padding: 14px 26px; border-radius: 16px; background: var(--glass); color: #fff; font-size: 25px;
        border: 1px solid var(--hair); line-height: 1.38; text-align: center; backdrop-filter: blur(10px);
        opacity: 0; transition: opacity .28s ease, transform .28s ease; text-wrap: balance; }
      .caption.show { opacity: 1; transform: translate(-50%, 0); }

      .spot { position: fixed; left: 50%; top: 50%; width: 0; height: 0; border-radius: 16px;
        box-shadow: 0 0 0 200vmax rgba(5, 8, 22, .62); display: none; }
      .spot.show { display: block; animation: spot-in .55s cubic-bezier(.2, .8, .2, 1); }
      @keyframes spot-in { from { opacity: 0; transform: scale(1.35); } }

      .ring { position: fixed; border-radius: 14px; display: none;
        filter: drop-shadow(0 0 3px var(--tint)); }
      .ring.show { display: block; animation: ring-glow 2.2s ease-in-out .7s infinite alternate; }
      .ring svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
      .ring rect { x: 1.5px; y: 1.5px; width: calc(100% - 3px); height: calc(100% - 3px); rx: 12px;
        fill: none; stroke-width: 3px; stroke-linecap: round; stroke-dasharray: 1; stroke-dashoffset: 0; }
      .ring.show rect { animation: ring-draw .75s cubic-bezier(.65, 0, .35, 1); }
      .ring .halo { position: absolute; inset: 0; border-radius: 14px; border: 2px solid var(--accent);
        opacity: 0; }
      .ring.show .halo { animation: ring-halo .9s ease-out .35s; }
      @keyframes ring-draw { from { stroke-dashoffset: 1; } }
      @keyframes ring-glow { to { filter: drop-shadow(0 0 6px var(--tint)); } }
      @keyframes ring-halo { from { opacity: .35; inset: 0; } to { opacity: 0; inset: -8px; border-radius: 20px; } }

      .callout { position: fixed; left: 0; top: 0; display: none; align-items: center; gap: 10px;
        max-width: 420px; padding: 9px 16px 9px 13px; border-radius: 12px; background: var(--glass);
        color: #fff; border: 1px solid var(--hair); font-size: 17px; line-height: 1.3; font-weight: 600;
        letter-spacing: .005em; box-shadow: 0 10px 34px rgba(0, 0, 0, .38);
        --dx: 0px; --dy: 8px; }
      .callout.show { display: flex; animation: callout-in .42s cubic-bezier(.22, .61, .36, 1) .18s backwards; }
      .callout .dot { flex: none; width: 9px; height: 9px; border-radius: 50%;
        background: linear-gradient(135deg, var(--accent), var(--accent2)); }
      .callout .arrow { position: absolute; width: 12px; height: 12px; background: rgb(22, 22, 24);
        border: 1px solid var(--hair); border-top: 0; border-left: 0; }
      .callout.top .arrow { bottom: -6.5px; transform: rotate(45deg); }
      .callout.bottom .arrow { top: -6.5px; transform: rotate(225deg); }
      .callout.left .arrow { right: -6.5px; transform: rotate(-45deg); }
      .callout.right .arrow { left: -6.5px; transform: rotate(135deg); }
      .callout.inside .arrow { display: none; }
      @keyframes callout-in { from { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(.9); } }

      .ripple { position: fixed; width: 0; height: 0; }
      .ripple i { position: absolute; left: -24px; top: -24px; width: 48px; height: 48px;
        border-radius: 50%; opacity: 0; }
      .ripple .fill { background: radial-gradient(circle, var(--glow) 0%, var(--tint) 55%, transparent 72%);
        animation: rip-fill .5s ease-out; }
      .ripple .wave { border: 2.5px solid var(--accent); animation: rip-wave .7s cubic-bezier(.2, .7, .3, 1); }
      .ripple .late { border-color: var(--accent2); animation-delay: .13s; }
      @keyframes rip-fill { from { opacity: 1; transform: scale(.2); } to { opacity: 0; transform: scale(1.1); } }
      @keyframes rip-wave { from { opacity: .95; transform: scale(.25); } to { opacity: 0; transform: scale(1.9); } }

      .cursor { position: fixed; width: 0; height: 0; opacity: 0; transition: opacity .2s ease; }
      .cursor.show { opacity: 1; }
      .cursor svg { position: absolute; left: -5px; top: -3px; transform-origin: 5px 3px;
        filter: drop-shadow(0 3px 5px rgba(0, 0, 0, .45)); }
      .cursor.press svg { animation: cursor-press .32s cubic-bezier(.3, 0, .2, 1); }
      @keyframes cursor-press { 35% { transform: scale(.78); } 70% { transform: scale(1.06); } }

      .keys { position: fixed; left: 50%; bottom: 44px; display: flex; align-items: center; gap: 8px;
        padding: 10px 12px; border-radius: 18px; background: var(--glass);
        border: 1px solid var(--hair); backdrop-filter: blur(14px);
        box-shadow: 0 10px 34px rgba(0, 0, 0, .38); opacity: 0;
        transform: translate(-50%, 10px); transition: opacity .25s ease, transform .25s ease; }
      .keys.show { opacity: 1; transform: translate(-50%, 0); }
      .key { min-width: 40px; height: 40px; padding: 0 13px; display: grid; place-items: center;
        border-radius: 10px; background: linear-gradient(180deg, #ffffff, #e4e4e7); color: #1c1c1e;
        font-size: 19px; line-height: 1; font-weight: 650; white-space: pre;
        box-shadow: 0 2px 0 #a8a8ad, 0 4px 10px rgba(0, 0, 0, .3);
        animation: key-in .24s cubic-bezier(.34, 1.56, .64, 1); }
      .key.text { justify-items: start; font-weight: 550; max-width: 520px; overflow: hidden; }
      .plus { color: rgba(255, 255, 255, .55); font-size: 18px; font-weight: 600; }
      @keyframes key-in { from { opacity: 0; transform: translateY(6px) scale(.85); } }

      .sync { position: fixed; inset: 0; background: #ff00ff; display: none; }
      .sync.show { display: block; }
    \`;

    shadow.innerHTML = \`<div class="layer">
      <div class="spot"></div>
      <div class="ring"><svg><defs><linearGradient id="demo-ring" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" class="stop-a"/><stop offset="1" class="stop-b"/></linearGradient></defs>
        <rect pathLength="1" stroke="url(#demo-ring)"/></svg><div class="halo"></div></div>
      <div class="callout"><span class="dot"></span><span class="text"></span><span class="arrow"></span></div>
      <div class="chapter"><span class="dot"></span><span class="chapter-text"></span></div>
      <div class="caption"></div>
      <div class="keys"></div>
      <div class="card"><h1></h1><h2></h2></div>
      <div class="cursor"><svg width="30" height="34" viewBox="0 0 30 34"><path d="M5 3v23.5l6.3-5.6 4.3 9.6 4.4-2-4.2-9.4h8.4z" fill="#0d0e1a" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg></div>
      <div class="sync"></div>
    </div>\`;

    const layer = shadow.querySelector('.layer');
    layer.style.setProperty('--accent', THEME.accent);
    layer.style.setProperty('--accent2', THEME.accent2);
    layer.style.setProperty('--font', THEME.font);
    layer.style.setProperty('--card', THEME.cardBackground);
    shadow.querySelector('.stop-a').style.stopColor = THEME.accent;
    shadow.querySelector('.stop-b').style.stopColor = THEME.accent2;

    // Constructable stylesheets go through the CSSOM, so a page CSP without 'unsafe-inline' cannot
    // strip them the way it strips an injected <style> element.
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement('style');
      style.textContent = css;
      shadow.appendChild(style);
    }

    (document.body || document.documentElement).appendChild(host);
    state.root = host;
    state.shadow = shadow;
    return shadow;
  }

  const $ = (sel) => mount().querySelector(sel);
  const px = (n) => Math.round(n) + 'px';

  function replayEntrance(el) {
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /* Wide scrollable elements run far past the viewport, so the ring is kept inside it. */
  function ringBox(target) {
    const r = target.getBoundingClientRect();
    const x = Math.max(r.left - 6, 4);
    const y = Math.max(r.top - 6, 4);
    const right = Math.min(r.right + 6, window.innerWidth - 4);
    const bottom = Math.min(r.bottom + 6, window.innerHeight - 4);
    return { x: Math.round(x), y: Math.round(y), w: Math.max(Math.round(right - x), 0), h: Math.max(Math.round(bottom - y), 0) };
  }

  function hasContentAt(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el && el.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    if (!el) return false;
    if (el.closest('img,svg,video,canvas,input,textarea,select,button,iframe')) return true;
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects())
        if (x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) return true;
    }
    return false;
  }

  function shareOverContent(x, y, w, h) {
    let hits = 0;
    for (let col = 0; col < 7; col += 1)
      for (let row = 0; row < 3; row += 1)
        if (hasContentAt(x + (w * (col + 0.5)) / 7, y + (h * (row + 0.5)) / 3)) hits += 1;
    return hits / 21;
  }

  function calloutSpots(box, cw, ch) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 15;
    const edge = 10;
    const fits = (s) => s.x >= edge && s.y >= edge && s.x + cw <= vw - edge && s.y + ch <= vh - edge;
    const xs = [box.x, box.x + box.w / 2 - cw / 2, box.x + box.w - cw];
    const ys = [box.y, box.y + box.h / 2 - ch / 2, box.y + box.h - ch];
    if (box.w <= cw + 48) xs.unshift(xs.splice(1, 1)[0]);
    if (box.h <= ch + 120) ys.unshift(ys.splice(1, 1)[0]);
    const spots = [];
    for (const x of xs) spots.push({ side: 'top', x, y: box.y - gap - ch, dy: 10 });
    for (const x of xs) spots.push({ side: 'bottom', x, y: box.y + box.h + gap, dy: -10 });
    for (const y of ys) spots.push({ side: 'right', x: box.x + box.w + gap, y, dx: -10 });
    for (const y of ys) spots.push({ side: 'left', x: box.x - gap - cw, y, dx: 10 });
    const outside = spots.filter(fits);
    const inset = 14;
    const inside = [
      { x: box.x + inset, y: box.y + inset },
      { x: box.x + box.w - cw - inset, y: box.y + inset },
      { x: box.x + inset, y: box.y + box.h - ch - inset },
      { x: box.x + box.w - cw - inset, y: box.y + box.h - ch - inset },
    ].map((s) => ({ ...s, side: 'inside', dy: -8, penalty: 0.2 })).filter(fits);
    return [...outside, ...inside];
  }

  function placeCallout(box) {
    const el = $('.callout');
    if (!el.classList.contains('show')) return;
    const cw = el.offsetWidth;
    const ch = el.offsetHeight;
    const spots = calloutSpots(box, cw, ch);
    /* A callout that hops sides while the page scrolls is worse than one in second-best place. */
    let at = spots.find((s, index) => hl.spot && s.side === hl.spot.side && index === hl.spot.index);
    if (!at) {
      let best = Infinity;
      spots.forEach((spot, index) => {
        const score = shareOverContent(spot.x, spot.y, cw, ch) + index * 0.012 + (spot.penalty || 0);
        if (score < best) { best = score; at = spot; hl.spot = { side: spot.side, index }; }
      });
    }
    if (!at) {
      at = { side: 'inside', x: Math.max(10, Math.min(box.x + 14, window.innerWidth - cw - 10)),
        y: Math.max(10, Math.min(box.y + 14, window.innerHeight - ch - 10)), dy: -8 };
      hl.spot = null;
    }
    el.classList.remove('top', 'bottom', 'left', 'right', 'inside');
    el.classList.add(at.side);
    el.style.left = px(at.x);
    el.style.top = px(at.y);
    hl.labelRect = { x: Math.round(at.x), y: Math.round(at.y), w: cw, h: ch };
    el.style.setProperty('--dx', (at.dx || 0) + 'px');
    el.style.setProperty('--dy', (at.dy || 0) + 'px');
    const arrow = el.querySelector('.arrow');
    arrow.style.left = arrow.style.top = '';
    const within = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
    if (at.side === 'top' || at.side === 'bottom') {
      const aim = within(at.x + cw / 2, box.x + 18, box.x + box.w - 18) - at.x;
      arrow.style.left = px(within(aim, 16, cw - 16) - 6);
    } else if (at.side !== 'inside') {
      const aim = within(at.y + ch / 2, box.y + 14, box.y + box.h - 14) - at.y;
      arrow.style.top = px(within(aim, 12, ch - 12) - 6);
    }
  }

  function place(force) {
    if (!hl.target) return null;
    const box = ringBox(hl.target);
    const key = [box.x, box.y, box.w, box.h, window.innerWidth, window.innerHeight].join(',');
    if (!force && key === hl.key) return box;
    hl.key = key;
    const away = !box.w || !box.h;
    for (const el of [$('.ring'), $('.spot')])
      Object.assign(el.style, { left: px(box.x), top: px(box.y), width: px(box.w), height: px(box.h) });
    for (const el of [$('.ring'), $('.callout')]) el.style.visibility = away ? 'hidden' : '';
    if (!away) placeCallout(box);
    if (!force) {
      clearTimeout(hl.moved);
      /* Scrolled out of view counts as gone until it comes back. */
      hl.moved = setTimeout(() => pageEvents.push(box.w && box.h
        ? { at: Date.now(), type: 'highlight', ...describe(box), moved: true }
        : { at: Date.now(), type: 'clearHighlight' }), 160);
    }
    return box;
  }

  function describe(box) {
    const labelled = $('.callout').classList.contains('show');
    return { rect: box, label: hl.label || undefined, labelRect: labelled ? hl.labelRect : undefined, scrim: hl.scrim || undefined };
  }

  function follow() {
    cancelAnimationFrame(hl.raf);
    if (!hl.target) return;
    place(false);
    hl.raf = requestAnimationFrame(follow);
  }

  const frame = () => new Promise((done) => {
    const timer = setTimeout(done, 120);
    requestAnimationFrame(() => { clearTimeout(timer); done(); });
  });

  const api = {
    async card(title, subtitle) {
      const el = $('.card');
      el.querySelector('h1').textContent = title || '';
      el.querySelector('h2').textContent = subtitle || '';
      el.classList.add('show');
    },
    async hideCard() { $('.card').classList.remove('show'); },

    chapter(text) {
      const el = $('.chapter');
      if (!text) { el.classList.remove('show'); return; }
      el.querySelector('.chapter-text').textContent = text;
      el.classList.add('show');
    },

    caption(text) {
      const el = $('.caption');
      if (!THEME.captions || !text) { el.classList.remove('show'); return; }
      el.textContent = text;
      el.classList.add('show');
    },

    /* Returns the ring's rect and the callout's, in CSS pixels, or false when nothing matched. */
    highlight(selector, label, options) {
      const target = api.resolve(selector);
      if (!target) { api.clearHighlight(); return false; }
      // A cell in a wide table can sit thousands of pixels outside the viewport; the clamping
      // would then draw a zero-width ring and silently show nothing.
      const first = target.getBoundingClientRect();
      if (first.right < 0 || first.left > window.innerWidth || first.bottom < 0 || first.top > window.innerHeight) {
        target.scrollIntoView({ block: 'nearest', inline: 'center' });
      }
      hl.target = target;
      hl.spot = null;
      hl.label = label || '';
      hl.labelRect = null;
      const callout = $('.callout');
      callout.querySelector('.text').textContent = label || '';
      if (label) replayEntrance(callout);
      else callout.classList.remove('show');
      replayEntrance($('.ring'));
      const box = place(true);
      api.scrim(!!(options && options.scrim));
      follow();
      return describe(box);
    },

    clearHighlight() {
      cancelAnimationFrame(hl.raf);
      clearTimeout(hl.moved);
      hl.target = null;
      hl.key = '';
      for (const sel of ['.ring', '.callout']) $(sel).classList.remove('show');
      api.scrim(false);
    },

    /* With a highlight up the dim leaves a hole around it; without one it covers the page. */
    scrim(on) {
      const el = $('.spot');
      if (!on) { el.classList.remove('show'); hl.scrim = false; return; }
      if (!hl.target) Object.assign(el.style, { left: '50%', top: '50%', width: '0px', height: '0px' });
      if (!hl.scrim) replayEntrance(el);
      hl.scrim = true;
    },

    ripple(x, y) {
      const dot = document.createElement('div');
      dot.className = 'ripple';
      dot.innerHTML = '<i class="fill"></i><i class="wave"></i><i class="wave late"></i>';
      dot.style.left = x + 'px';
      dot.style.top = y + 'px';
      const cursor = $('.cursor');
      mount().querySelector('.layer').insertBefore(dot, cursor);
      cursor.classList.remove('press');
      void cursor.offsetWidth;
      cursor.classList.add('press');
      setTimeout(() => dot.remove(), 900);
    },

    cursor(x, y, show = true) {
      const el = $('.cursor');
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.classList.toggle('show', show);
    },

    /* Key badges: an array of key names, or one string of typed text. Empty hides them. */
    keys(labels, holdMs) {
      const el = $('.keys');
      clearTimeout(state.keysTimer);
      if (!labels || !labels.length) { el.classList.remove('show'); return; }
      const typed = typeof labels === 'string';
      const wasTyping = typed && el.dataset.typed === '1' && el.classList.contains('show');
      if (wasTyping) {
        el.querySelector('.key').textContent = labels;
      } else {
        el.textContent = '';
        (typed ? [labels] : labels).forEach((label, index) => {
          if (index) {
            const plus = document.createElement('span');
            plus.className = 'plus';
            plus.textContent = '+';
            el.appendChild(plus);
          }
          const key = document.createElement('span');
          key.className = typed ? 'key text' : 'key';
          key.textContent = label;
          el.appendChild(key);
        });
      }
      el.dataset.typed = typed ? '1' : '';
      const caption = $('.caption');
      el.style.bottom = caption.classList.contains('show') ? px(caption.offsetHeight + 64) : '';
      el.classList.add('show');
      state.keysTimer = setTimeout(() => el.classList.remove('show'), holdMs || 1500);
    },

    /* Hands over, and forgets, what was noted since the last call. */
    drain() { return pageEvents.splice(0); },

    /* A full-frame colour the recorder looks for in the captured file to line up its clock. */
    async syncMark(on) {
      $('.sync').classList.toggle('show', !!on);
      await frame();
      await frame();
      return Date.now();
    },

    /**
     * Deep query that also walks shadow roots, because most component frameworks render into them.
     * Supports Playwright's text= syntax and descendant selectors that cross a shadow
     * boundary (e.g. "my-table thead"), which a plain querySelector can never match.
     */
    resolve(selector) {
      const roots = (from) => {
        const found = [from];
        const walk = (root) => {
          for (const el of root.querySelectorAll?.('*') ?? []) {
            // The overlay draws the narration caption, so its own text must never be a match.
            if (el.id === '__demo_overlay') continue;
            if (el.shadowRoot) {
              found.push(el.shadowRoot);
              walk(el.shadowRoot);
            }
          }
        };
        walk(from);
        return found;
      };

      const visible = (el) => {
        const r = el.getBoundingClientRect?.();
        return !!r && r.width > 0 && r.height > 0;
      };

      const byText = (from, needle) => {
        const want = needle.trim().toLowerCase();
        const out = [];
        // A menu item nests several wrapper divs, so the nearest div would ring only the label.
        const clickable = 'a,button,[role=button],[role=menuitem],[role=option],li';
        for (const root of roots(from)) {
          for (const el of root.querySelectorAll?.('*') ?? []) {
            if (el.children.length) continue;
            const text = (el.textContent || '').trim().toLowerCase();
            if (text === want || (want.length > 3 && text.includes(want))) {
              out.push(el.closest?.(clickable) ?? el.closest?.('div') ?? el);
            }
          }
        }
        return out;
      };

      const all = (from, sel) => {
        if (sel.startsWith('text=')) return byText(from, sel.slice(5).replace(/^["']|["']$/g, ''));
        const out = [];
        for (const root of roots(from)) out.push(...(root.querySelectorAll?.(sel) ?? []));
        return out;
      };

      const pick = (els) => els.find(visible) ?? els[0] ?? null;

      // Fast path: the whole selector matches inside a single root.
      const whole = all(document, selector);
      if (whole.length) return pick(whole);

      // Comma/child/sibling combinators can't be split safely; nothing more to try.
      if (/[,>~+]/.test(selector)) return null;
      // Double-escaped: this whole function body lives in a template literal, so a lone
      // backslash-s would reach the browser as a plain "s" and split on that letter.
      const parts = selector.split(/\\s+/).filter(Boolean);
      if (parts.length < 2) return null;

      // Walk segment by segment across shadow boundaries, backtracking over every candidate:
      // the first td.cell is the selection cell, so taking only the first match dead-ends.
      const search = (scope, [head, ...rest]) => {
        const candidates = all(scope, head);
        if (!rest.length) return pick(candidates);
        for (const cand of candidates) {
          const hit = search(cand.shadowRoot ?? cand, rest);
          if (hit) return hit;
        }
        return null;
      };
      return search(document, parts);
    },

    async reset() {
      api.clearHighlight();
      api.caption('');
      api.keys(null);
      await api.hideCard();
    }
  };

  window.__demo = api;
  ready(mount);
})();`;
}
