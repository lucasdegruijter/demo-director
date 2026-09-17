/**
 * Injected into every page/frame before any app script runs. Everything the demo draws on top of
 * Profit Web (chapter cards, subtitles, spotlights, click ripples) lives here, so it ends up in the
 * recording without any post-production compositing.
 *
 * `origins` limits the injection to the demo host: the AFAS Online login pages are a different
 * origin with a stricter CSP, and they must never carry demo chrome anyway.
 */
export function overlaySource(theme, origins = []) {
  return `(() => {
  if (window.__demo) return;
  const ORIGINS = ${JSON.stringify(origins)};
  if (ORIGINS.length && !ORIGINS.includes(location.origin)) return;
  const THEME = ${JSON.stringify(theme)};
  const state = { root: null, shadow: null };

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
      .layer { position: fixed; inset: 0; pointer-events: none; font-family: \${THEME.font}; }
      .card { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center;
        justify-content: center; gap: 18px; background: \${THEME.cardBackground}; color: #fff;
        opacity: 0; transition: opacity .45s ease; }
      .card.show { opacity: 1; }
      /* The host page's line-height is inherited into the shadow root; without an explicit one a
         wrapping title draws its lines on top of each other. */
      .card h1 { margin: 0; font-size: 54px; line-height: 1.18; font-weight: 650; letter-spacing: -.02em;
        text-align: center; max-width: 74%; text-wrap: balance; }
      .card h2 { margin: 0; font-size: 26px; line-height: 1.35; font-weight: 400; opacity: .78; text-align: center; max-width: 70%; }
      .card h2:empty { display: none; }
      .chapter { position: fixed; left: 48px; bottom: 132px; display: flex; align-items: center; gap: 14px;
        padding: 12px 22px 12px 18px; border-radius: 999px; background: rgba(11,34,51,.9); color: #fff;
        font-size: 21px; font-weight: 550; backdrop-filter: blur(8px); opacity: 0;
        transform: translateY(12px); transition: opacity .35s ease, transform .35s ease; }
      .chapter.show { opacity: 1; transform: none; }
      .chapter .dot { width: 11px; height: 11px; border-radius: 50%; background: \${THEME.accent}; }
      .caption { position: fixed; left: 50%; bottom: 46px; transform: translate(-50%, 10px); max-width: 76%;
        padding: 14px 26px; border-radius: 14px; background: rgba(8,20,30,.86); color: #fff; font-size: 25px;
        line-height: 1.38; text-align: center; backdrop-filter: blur(10px); opacity: 0;
        transition: opacity .28s ease, transform .28s ease; text-wrap: balance; }
      .caption.show { opacity: 1; transform: translate(-50%, 0); }
      .ring { position: fixed; border-radius: 12px; border: 3px solid \${THEME.accent};
        box-shadow: 0 0 0 4px rgba(0,121,193,.22), 0 8px 28px rgba(0,0,0,.28); opacity: 0;
        transition: opacity .25s ease, all .3s cubic-bezier(.4,0,.2,1); }
      .ring.show { opacity: 1; }
      .ring .tag { position: absolute; left: 0; top: -34px; padding: 5px 12px; border-radius: 8px;
        background: \${THEME.accent}; color: #fff; font-size: 16px; font-weight: 600; white-space: nowrap; }
      .scrim { position: fixed; inset: 0; background: rgba(6,16,24,.55); opacity: 0; transition: opacity .3s ease; }
      .scrim.show { opacity: 1; }
      .ripple { position: fixed; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%;
        border: 2px solid \${THEME.accent}; background: rgba(0,121,193,.28); animation: pop .5s ease-out forwards; }
      @keyframes pop { from { transform: scale(.3); opacity: .95; } to { transform: scale(2.4); opacity: 0; } }
      .cursor { position: fixed; width: 24px; height: 24px; margin: -2px 0 0 -2px; opacity: 0;
        transition: opacity .2s ease; filter: drop-shadow(0 2px 4px rgba(0,0,0,.4)); }
      .cursor.show { opacity: 1; }
    \`;

    shadow.innerHTML = \`<div class="layer">
      <div class="scrim" part="scrim"></div>
      <div class="chapter"><span class="dot"></span><span class="chapter-text"></span></div>
      <div class="caption"></div>
      <div class="card"><h1></h1><h2></h2></div>
      <svg class="cursor" width="24" height="24" viewBox="0 0 24 24"><path d="M5 2l14 9-6 1.2 3.2 6.4-2.6 1.3L10.4 13 5 17z" fill="#111" stroke="#fff" stroke-width="1.4"/></svg>
    </div>\`;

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
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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

    highlight(selector, label) {
      const target = api.resolve(selector);
      const ring = $('.ring') || (() => {
        const created = document.createElement('div');
        created.className = 'ring';
        created.innerHTML = '<span class="tag"></span>';
        mount().querySelector('.layer').appendChild(created);
        return created;
      })();
      if (!target) { ring.classList.remove('show'); return false; }
      // A cell in a wide table can sit thousands of pixels outside the viewport; the clamping
      // below would then draw a zero-width ring and silently show nothing.
      const first = target.getBoundingClientRect();
      if (first.right < 0 || first.left > window.innerWidth || first.bottom < 0 || first.top > window.innerHeight) {
        target.scrollIntoView({ block: 'nearest', inline: 'center' });
      }
      const r = target.getBoundingClientRect();
      // Wide scrollable elements (a full thead is ~2800px) would draw a ring with its right
      // edge off-screen, so keep the box inside the viewport.
      const left = Math.max(r.left - 6, 4);
      const top = Math.max(r.top - 6, 4);
      const right = Math.min(r.right + 6, window.innerWidth - 4);
      const bottom = Math.min(r.bottom + 6, window.innerHeight - 4);
      Object.assign(ring.style, { left: left + 'px', top: top + 'px', width: Math.max(right - left, 0) + 'px', height: Math.max(bottom - top, 0) + 'px' });
      const tag = ring.querySelector('.tag');
      tag.textContent = label || '';
      tag.style.display = label ? '' : 'none';
      /* The tag sits above the ring and starts at its left edge, so a target at the top of the page
         — a column header — or one against the right edge — a trailing button — pushes it out of
         the frame, where it is cut off without a word. Hang it under the ring when there is no room
         above, and pull it back inside when it runs past the right edge. */
      tag.style.top = top < 40 ? (Math.max(bottom - top, 0) + 8) + 'px' : '';
      tag.style.left = '0px';
      const overhang = left + tag.offsetWidth - (window.innerWidth - 8);
      if (overhang > 0) tag.style.left = -Math.min(overhang, left - 4) + 'px';
      ring.classList.add('show');
      return true;
    },
    clearHighlight() { const r = $('.ring'); if (r) r.classList.remove('show'); },

    scrim(on) { $('.scrim').classList.toggle('show', !!on); },

    ripple(x, y) {
      const dot = document.createElement('div');
      dot.className = 'ripple';
      dot.style.left = x + 'px';
      dot.style.top = y + 'px';
      mount().querySelector('.layer').appendChild(dot);
      setTimeout(() => dot.remove(), 520);
    },

    cursor(x, y, show = true) {
      const el = $('.cursor');
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.classList.toggle('show', show);
    },

    /**
     * Deep query that also walks shadow roots, because most component frameworks render into them.
     * Supports Playwright's text= syntax and descendant selectors that cross a shadow
     * boundary (e.g. "afas-table thead"), which a plain querySelector can never match.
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
      api.scrim(false);
      api.caption('');
      await api.hideCard();
    }
  };

  window.__demo = api;
  ready(mount);
})();`;
}
