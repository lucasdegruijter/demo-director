import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { loadConfig } from "../src/config.mjs";
import { render } from "../src/render.mjs";
import { ffmpeg, probeDuration, run } from "../src/shell.mjs";

/**
 * Runs the real render() over a made-up version 2 timeline, without recording anything.
 * Flags: --preset <name>, --theme <json>, --resolution <WxH>, --fresh, --cards (adds every kind of
 * information card), --scenes <ids> (which scenes and cards, in which order), --name <file name>.
 */
const flag = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : (process.argv[at + 1] ?? true);
};

const theme = JSON.parse(flag("theme") ?? "{}");
if (flag("preset")) theme.preset = flag("preset");
const config = loadConfig({
  demo: "smoke",
  overrides: {
    output: {
      dir: "out/render-fixture",
      finalName: `${flag("name") ?? `fixture-${theme.preset ?? "default"}`}.mp4`,
      ...(flag("resolution") ? { resolution: flag("resolution") } : {}),
    },
    target: { baseUrl: "https://orders.example.com" },
    voice: { provider: "say" },
    theme,
  },
});
const viewport = { width: 1600, height: 900 };
const CAPTURE_SCALE = 2;
const CAPTURE_FPS = 10;
const TYPE_MS = 90;
const BEAT_PAD = 450;

const SEARCH = { x: 1180, y: 36, w: 340, h: 44 };
const ROW = (n) => ({ x: 280, y: 140 + n * 64, w: 800, h: 64 });
const PANEL = { x: 1120, y: 140, w: 400, h: 420 };
const TOTAL = { x: 1140, y: 440, w: 360, h: 90 };

const story = [
  {
    id: "search",
    title: "Finding an order",
    beats: [
      { say: "Every order now lives on one searchable page." },
      {
        say: "Click the search box and type the name of a customer.",
        do: [
          { at: 900, type: "click", x: 1350, y: 58 },
          { at: 1400, type: "type", x: 1350, y: 58, rect: SEARCH, text: "Coffee" },
          { at: 2300, type: "key", keys: "Enter" },
        ],
      },
      {
        say: "The list narrows down while you type.",
        do: [
          { at: 300, type: "highlight", rect: { ...ROW(0), h: 128 }, label: "Two matches" },
          { at: 2600, type: "clearHighlight" },
        ],
      },
    ],
  },
  {
    id: "edit",
    title: "Editing without leaving the list",
    cardSubtitle: "The detail panel opens next to the row",
    beats: [
      {
        say: "Pick a row, and its details open right beside it.",
        do: [
          { at: 800, type: "click", x: 520, y: 236 },
          { at: 1500, type: "highlight", rect: PANEL, label: "Order details" },
        ],
      },
      {
        say: "The total updates the moment you change a quantity.",
        do: [
          { at: 200, type: "clearHighlight" },
          { at: 400, type: "zoom", rect: TOTAL, scale: 2.4 },
          { at: 2600, type: "zoomOut" },
        ],
      },
      {
        say: "And the rest of the list is still one scroll away.",
        do: [
          { at: 100, type: "chapter", text: "Further down the list" },
          { at: 200, type: "highlight", rect: ROW(6), label: "Still here" },
          { at: 500, type: "scroll", by: 320, durationMs: 700 },
          { at: 1250, type: "highlight", rect: { ...ROW(6), y: ROW(6).y - 320 }, label: "Still here", moved: true },
        ],
      },
    ],
  },
  {
    id: "wrap",
    title: "Saving",
    card: false,
    beats: [
      {
        say: "One click saves everything.",
        do: [
          { at: 700, type: "click", x: 1090, y: 58 },
          { at: 1100, type: "highlight", rect: { x: 280, y: 140, w: 1240, h: 520 }, label: "Saved" },
        ],
      },
    ],
  },
];

const says = (id, lines) =>
  lines.map((say, index) => ({ id: `${id}.${index + 1}`, say, holdMs: 0 }));

const cardScenes = [
  {
    id: "numbers",
    kind: "stat",
    kicker: "Why it matters",
    heading: "Finding an order, before and after",
    stats: [
      { value: "2:15 → 0:12", label: "from opening the app to the right order" },
      { value: "18×", label: "fewer clicks than the old screens" },
      { value: "1,240", label: "orders handled on day one" },
    ],
    beats: says("numbers", ["Finding an order used to take over two minutes. Now it takes twelve seconds."]),
  },
  {
    id: "why",
    kind: "bullets",
    heading: "What changed",
    bullets: [
      { text: "One page for every order", note: "No more hopping between screens", icon: "doc" },
      { text: "Search that narrows as you type", icon: "search" },
      { text: "Edits happen next to the row", icon: "bolt" },
    ],
    beats: says("why", [
      "Every order lives on one page.",
      "Search narrows the list while you type.",
      "And you edit right next to the row.",
    ]),
  },
  {
    id: "quote",
    kind: "quote",
    quote: "I stopped keeping a spreadsheet next to it. Everything I need is on the one page.",
    by: "Maya Jansen",
    role: "Order desk, Coffee Company",
    durationMs: 5600,
    beats: [],
  },
  {
    id: "compare",
    kind: "compare",
    heading: "Changing a quantity",
    before: { value: "7 clicks", title: "Open, edit, save, go back", items: ["Leaves the list", "Total updates after saving"] },
    after: { value: "2 clicks", title: "Edit in the panel", items: ["The list stays put", "Total updates as you type"] },
    durationMs: 6000,
    beats: [],
  },
];

const midSceneCard = {
  at: 250,
  type: "card",
  kind: "stat",
  title: "While you type",
  stats: [{ value: "40 ms", label: "from keystroke to a narrower list" }],
};

const appHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; }
  body { margin: 0; width: 1600px; height: 900px; overflow: hidden; background: #f5f6f8; color: #1c2430;
    font: 15px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif; }
  .side { position: absolute; inset: 0 auto 0 0; width: 240px; background: #18212f; color: #c8d1de; padding: 28px 22px; }
  .side b { display: block; color: #fff; font-size: 19px; margin-bottom: 30px; }
  .side div { padding: 11px 12px; border-radius: 8px; margin-bottom: 4px; }
  .side .on { background: #26344a; color: #fff; }
  h1 { position: absolute; left: 280px; top: 30px; margin: 0; font-size: 30px; }
  .search, .save { position: absolute; top: 36px; height: 44px; border-radius: 10px; display: flex; align-items: center; }
  .search { left: 1180px; width: 340px; background: #fff; border: 1.5px solid #cfd6e0; padding: 0 14px; color: #8b95a5; }
  .search.focus { border-color: #2563eb; box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.16); color: #1c2430; }
  .save { left: 1020px; width: 140px; background: #2563eb; color: #fff; font-weight: 600; justify-content: center; }
  .list { position: absolute; left: 280px; top: 140px; width: 1240px; }
  .row { height: 64px; display: grid; grid-template-columns: 110px 1fr 160px 120px; align-items: center; padding: 0 20px;
    background: #fff; border-bottom: 1px solid #e6e9ee; }
  .row.hide { display: none; }
  .row.picked { background: #eef4ff; }
  .tag { justify-self: start; padding: 3px 10px; border-radius: 99px; background: #e7f6ec; color: #18794e; font-size: 13px; }
  .panel { position: absolute; left: 1120px; top: 140px; width: 400px; height: 420px; background: #fff; border-radius: 14px;
    box-shadow: 0 18px 50px rgba(20, 30, 50, 0.2); padding: 26px; opacity: 0; transform: translateX(30px); }
  .panel h2 { margin: 0 0 16px; font-size: 21px; }
  .panel p { margin: 0 0 9px; color: #5b6676; }
  .total { position: absolute; left: 20px; top: 300px; width: 360px; height: 90px; border-radius: 12px; background: #f3f6fb;
    display: flex; align-items: center; justify-content: space-between; padding: 0 22px; font-size: 17px; }
  .total b { font-size: 30px; }
  .ring { position: absolute; border: 3px solid #7c3aed; border-radius: 12px; box-shadow: 0 0 0 4px rgba(124, 58, 237, 0.2); display: none; }
  .ring span { position: absolute; left: 0; top: -34px; padding: 5px 12px; border-radius: 8px; background: #7c3aed; color: #fff;
    font-size: 16px; font-weight: 600; white-space: nowrap; }
  .cross { position: absolute; width: 22px; height: 22px; margin: -11px 0 0 -11px;
    background: linear-gradient(#e11d48, #e11d48) center / 2px 100% no-repeat, linear-gradient(#e11d48, #e11d48) center / 100% 2px no-repeat; }
  .ripple { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%;
    border: 2px solid #7c3aed; background: rgba(124, 58, 237, 0.28); display: none; }
  .cursor { position: absolute; width: 24px; height: 24px; margin: -2px 0 0 -2px; filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.4)); }
</style></head><body>
  <div class="side"><b>Storefront</b><div>Dashboard</div><div class="on">Orders</div><div>Customers</div><div>Products</div></div>
  <h1>Orders</h1>
  <div class="save">Save changes</div>
  <div class="search"><span id="query">Search orders</span></div>
  <div class="list" id="list"></div>
  <div class="panel" id="panel"><h2>Order #1042</h2><p>Coffee Company · Utrecht</p><p>3 × Espresso beans 1 kg</p><p>1 × Paper filters</p>
    <div class="total"><span>Total</span><b id="total">€ 86,40</b></div></div>
  <div id="marks"></div>
  <div class="ring" id="ring"><span></span></div>
  <div class="ripple" id="ripple"></div>
  <svg class="cursor" id="cursor" viewBox="0 0 24 24"><path d="M5 2l14 9-6 1.2 3.2 6.4-2.6 1.3L10.4 13 5 17z" fill="#111" stroke="#fff" stroke-width="1.4"/></svg>
<script>
  const names = ['Coffee Company', 'Bakery De Molen', 'Coffee & Co', 'Fietsen Jansen', 'Bloemen Vos', 'Studio Noord', 'Kaashuis West',
    'Drukkerij Punt', 'Atelier Zuid', 'Garage Oost', 'Boekhandel Lux', 'Tuin & Zo', 'Slagerij Brink', 'Hotel Centraal'];
  list.innerHTML = names.map((name, i) => '<div class="row" data-name="' + name + '"><span>#' + (1042 + i) +
    '</span><b>' + name + '</b><span>€ ' + (86 + i * 13) + ',40</span><span class="tag">Paid</span></div>').join('');
  const ease = (u) => u * u * (3 - 2 * u);
  const clamp = (u) => Math.min(1, Math.max(0, u));

  window.draw = (events, t) => {
    const clicks = events.filter((e) => e.type === 'click');
    marks.innerHTML = clicks.map((e) => '<i class="cross" style="left:' + e.x + 'px;top:' + e.y + 'px"></i>').join('');

    let from = { x: 1500, y: 860, t: 0 };
    let at = from;
    for (const click of clicks) {
      const start = Math.max(from.t, click.t - 600);
      if (t >= start) {
        const u = ease(clamp((t - start) / (click.t - start || 1)));
        at = { x: from.x + (click.x - from.x) * u, y: from.y + (click.y - from.y) * u };
      }
      from = { x: click.x, y: click.y, t: click.t };
    }
    cursor.style.left = at.x + 'px';
    cursor.style.top = at.y + 'px';

    const hit = clicks.filter((e) => t >= e.t && t < e.t + 500).pop();
    ripple.style.display = hit ? 'block' : 'none';
    if (hit) {
      const u = (t - hit.t) / 500;
      ripple.style.left = hit.x + 'px';
      ripple.style.top = hit.y + 'px';
      ripple.style.transform = 'scale(' + (0.3 + 2.1 * u) + ')';
      ripple.style.opacity = 1 - u;
    }

    const typed = events.filter((e) => e.type === 'type' && t >= e.t).pop();
    const text = typed ? typed.text.slice(0, Math.floor((t - typed.t) / ${TYPE_MS}) + 1) : '';
    query.textContent = text || 'Search orders';
    query.parentElement.classList.toggle('focus', !!typed);
    for (const row of document.querySelectorAll('.row'))
      row.classList.toggle('hide', !!text && !row.dataset.name.toLowerCase().includes(text.toLowerCase()));

    const picked = clicks.find((e) => e.x < 1000 && e.y > 140 && t >= e.t);
    const open = picked ? ease(clamp((t - picked.t) / 350)) : 0;
    panel.style.opacity = open;
    panel.style.transform = 'translateX(' + 30 * (1 - open) + 'px)';
    document.querySelectorAll('.row').forEach((row, i) =>
      row.classList.toggle('picked', !!picked && i === Math.floor((picked.y - 140) / 64)));
    const zoomed = events.find((e) => e.type === 'zoom' && t >= e.t + 900);
    total.textContent = zoomed ? '€ 115,20' : '€ 86,40';

    const scrolled = events.filter((e) => e.type === 'scroll')
      .reduce((sum, e) => sum + e.by * ease(clamp((t - e.t) / 700)), 0);
    list.style.transform = 'translateY(' + -scrolled + 'px)';

    const shown = events.filter((e) => (e.type === 'highlight' || e.type === 'clearHighlight') && t >= e.t).pop();
    ring.style.display = shown?.type === 'highlight' ? 'block' : 'none';
    if (shown?.type === 'highlight') {
      Object.assign(ring.style, { left: shown.rect.x + 'px', top: shown.rect.y + 'px',
        width: shown.rect.w + 'px', height: shown.rect.h + 'px' });
      ring.firstElementChild.textContent = shown.label;
    }
  };
</script></body></html>`;

async function narrate(text, file) {
  if (existsSync(file)) return;
  try {
    const raw = file.replace(/\.wav$/, ".aiff");
    await run("say", ["-o", raw, text]);
    await ffmpeg(["-y", "-i", raw, "-ar", "48000", file]);
    rmSync(raw);
  } catch {
    const length = Math.max(1.2, text.split(/\s+/).length * 0.33);
    await ffmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=330:duration=${length.toFixed(2)}`,
      "-af",
      "volume=0.2",
      "-ar",
      "48000",
      file,
    ]);
  }
}

async function buildFixture() {
  const audioDir = join(config.paths.out, "audio");
  mkdirSync(audioDir, { recursive: true });
  mkdirSync(config.paths.segments, { recursive: true });

  const timeline = {
    version: 2,
    title: "Orders, rebuilt",
    subtitle: "Search, edit and save without leaving the list",
    viewport,
    scenes: {},
  };
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: CAPTURE_SCALE,
  });
  await page.setContent(appHtml);

  for (const scene of story) {
    const beats = [];
    const events = [];
    let offset = 0;
    for (const [index, beat] of scene.beats.entries()) {
      const audio = join(audioDir, `${scene.id}.${index + 1}.wav`);
      await narrate(beat.say, audio);
      const audioMs = await probeDuration(audio);
      const extra = [];
      if (flag("cards") && scene.id === "search" && index === 2)
        extra.push(midSceneCard, { at: 3400, type: "hideCard" });
      const actions = [...(beat.do ?? []), ...extra]
        .map(({ at, ...event }) => ({ t: offset + at, ...event }))
        .sort((a, b) => a.t - b.t);
      const busyMs = Math.max(0, ...[...(beat.do ?? []), ...extra].map((a) => a.at)) + 600;
      const durationMs = Math.max(audioMs, busyMs) + BEAT_PAD;
      events.push(...actions);
      beats.push({
        id: `${scene.id}.${index + 1}`,
        offsetMs: offset,
        durationMs,
        text: beat.say,
        audio,
        audioMs,
      });
      offset += durationMs;
    }
    const totalMs = offset + 1200;

    const file = join(config.paths.segments, `${scene.id}.mp4`);
    if (!existsSync(file) || flag("fresh")) {
      const frames = join(config.paths.segments, `${scene.id}-frames`);
      mkdirSync(frames, { recursive: true });
      const count = Math.ceil((totalMs / 1000) * CAPTURE_FPS);
      for (let frame = 0; frame < count; frame += 1) {
        await page.evaluate(([list, t]) => window.draw(list, t), [
          events,
          (frame * 1000) / CAPTURE_FPS,
        ]);
        await page.screenshot({
          path: join(frames, `${String(frame).padStart(4, "0")}.jpg`),
          type: "jpeg",
          quality: 90,
        });
      }
      await ffmpeg([
        "-y",
        "-framerate",
        String(CAPTURE_FPS),
        "-i",
        join(frames, "%04d.jpg"),
        "-vf",
        `fps=${config.capture.fps}`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "16",
        "-pix_fmt",
        "yuv420p",
        file,
      ]);
      rmSync(frames, { recursive: true });
      console.log(`  drew ${scene.id} (${count} frames)`);
    }

    timeline.scenes[scene.id] = {
      title: scene.title,
      items: [],
      file,
      recordedAt: new Date().toISOString(),
      card: scene.card ?? true,
      cardSubtitle: scene.cardSubtitle ?? null,
      captureScale: CAPTURE_SCALE,
      beats,
      events,
    };
  }
  await browser.close();
  writeFileSync(
    join(config.paths.out, "timeline.json"),
    JSON.stringify(timeline, null, 2),
  );
  return timeline;
}

const timeline = await buildFixture();
const script = {
  intro: { kicker: "Product demo" },
  outro: { title: "That was Orders", closing: "Live for everyone on Monday." },
  scenes: flag("cards") ? cardScenes : [],
};
const everything = flag("cards")
  ? ["numbers", "search", "why", "edit", "quote", "wrap", "compare"]
  : story.map((scene) => scene.id);
const order = typeof flag("scenes") === "string" ? flag("scenes").split(",") : everything;
const started = Date.now();
const file = await render(config, timeline, {
  order,
  script,
});
console.log(
  `rendered ${file} (${(await probeDuration(file)) / 1000}s of video in ${((Date.now() - started) / 1000).toFixed(1)}s)`,
);
