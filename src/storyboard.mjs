import {
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { readReports } from "./report.mjs";
import { sleep } from "./shell.mjs";

const SHOTS = "storyboard";
const shotName = (beatId) => `${String(beatId).replace(/[^\w.-]+/g, "_")}.png`;

/** One frame per beat, taken once its actions are done and its highlight is still up. */
export async function shootBeat(page, config, beatId, { fast = false } = {}) {
  const dir = join(config.paths.out, SHOTS);
  mkdirSync(dir, { recursive: true });
  // A fast run has no narration to wait out, so give the page a moment to paint what just changed.
  if (fast) await sleep(250);
  await page
    .screenshot({ path: join(dir, shotName(beatId)), animations: "disabled" })
    .catch((error) =>
      console.warn(
        `   ⚠️ no storyboard frame for ${beatId}: ${error.message.split("\n")[0]}`,
      ),
    );
}

const escape = (text) =>
  String(text ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const isProblem = (a) => a.status === "warn" || a.status === "error";

function latestReportPerScene(reports) {
  const byScene = new Map();
  const newestFirst = [...reports].sort((a, b) =>
    String(b.generatedAt).localeCompare(String(a.generatedAt)),
  );
  for (const report of newestFirst)
    for (const action of report.actions ?? [])
      if (action.scene && !byScene.has(action.scene))
        byScene.set(action.scene, report);
  return byScene;
}

function issueHtml(a) {
  const what =
    a.type === "beat" ? "" : `${a.type}${a.target ? ` → ${a.target}` : ""}: `;
  const where = a.beat ? "" : `${a.phase}: `;
  return `<li class="${a.status}"><b>${a.status}</b> ${escape(where + what + (a.message ?? ""))}</li>`;
}

/** Writes out/storyboard.html from the script, the frames on disk and every dry-run report present. */
export function writeStoryboard(config, script) {
  const out = config.paths.out;
  mkdirSync(join(out, SHOTS), { recursive: true });
  const reportFor = latestReportPerScene(readReports(config));

  let shots = 0;
  let issues = 0;
  let beatCount = 0;
  const sections = script.scenes.map((scene, index) => {
    const report = reportFor.get(scene.id);
    const actions = (report?.actions ?? []).filter((a) => a.scene === scene.id);
    const sceneIssues = actions.filter((a) => !a.beat && isProblem(a));
    const lastScene = report?.actions?.at(-1)?.scene;
    const stopped =
      report && !report.completed && lastScene === scene.id
        ? `<li class="error"><b>run stopped</b> ${escape(report.message)}</li>`
        : "";

    const cards = scene.beats.map((beat) => {
      beatCount += 1;
      const file = join(out, SHOTS, shotName(beat.id));
      const beatIssues = actions.filter(
        (a) => a.beat === beat.id && isProblem(a),
      );
      issues += beatIssues.length;
      const has = existsSync(file);
      if (has) shots += 1;
      // The file name never changes, so the browser needs telling when the frame did.
      const src = `${SHOTS}/${encodeURIComponent(shotName(beat.id))}?v=${has ? Math.round(statSync(file).mtimeMs) : 0}`;
      const frame = has
        ? `<a class="frame" href="${src}" data-beat="${escape(beat.id)}"><img loading="lazy" src="${src}" alt="${escape(beat.id)}"></a>`
        : `<div class="frame missing">no frame yet</div>`;
      return `<article class="beat${beatIssues.length ? " flagged" : ""}">
  ${frame}
  <div class="body">
    <code>${escape(beat.id)}</code>
    <p class="${beat.say ? "say" : "say silent"}">${escape(beat.say || "no narration")}</p>
    ${beatIssues.length ? `<ul class="issues">${beatIssues.map(issueHtml).join("")}</ul>` : ""}
  </div>
</article>`;
    });
    issues += sceneIssues.length + (stopped ? 1 : 0);

    const state = !report
      ? "idle"
      : stopped || actions.some(isProblem)
        ? "bad"
        : "good";
    const nav = `<a class="${state}" href="#${escape(scene.id)}">${escape(scene.id)}</a>`;
    const html = `<section id="${escape(scene.id)}">
  <header>
    <span class="num">${String(index + 1).padStart(2, "0")}</span>
    <h2>${escape(scene.title)}</h2>
    <code>${escape(scene.id)}</code>
    <span class="meta">${scene.beats.length} beats${report ? "" : " · not walked yet"}</span>
  </header>
  ${sceneIssues.length || stopped ? `<ul class="issues">${stopped}${sceneIssues.map(issueHtml).join("")}</ul>` : ""}
  <div class="beats">${cards.join("\n")}</div>
</section>`;
    return { nav, html };
  });

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(script.title ?? config.demo.id)} — storyboard</title>
<style>
  :root { color-scheme: dark; --bg: #0b0d12; --panel: #141821; --line: #232936; --text: #e8ebf2;
    --dim: #8a93a6; --accent: #8b9cff; --good: #4ade80; --warn: #fbbf24; --bad: #f87171; }
  * { box-sizing: border-box; }
  body { margin: 0; background: radial-gradient(1200px 600px at 15% -10%, #1a2040 0%, transparent 60%) var(--bg);
    background-attachment: fixed; color: var(--text);
    font: 15px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  code { font: 12px/1 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--accent);
    background: rgba(139, 156, 255, .12); padding: 4px 7px; border-radius: 6px; }
  .top { max-width: 1560px; margin: 0 auto; padding: 56px 32px 20px; }
  .top h1 { margin: 0; font-size: 34px; letter-spacing: -.02em; }
  .top p { margin: 6px 0 0; color: var(--dim); font-size: 17px; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
  .stats span { border: 1px solid var(--line); background: var(--panel); border-radius: 999px;
    padding: 5px 14px; font-size: 13px; color: var(--dim); }
  .stats b { color: var(--text); font-weight: 600; }
  .stats .bad b { color: var(--warn); }
  nav { position: sticky; top: 0; z-index: 5; backdrop-filter: blur(14px);
    background: rgba(11, 13, 18, .78); border-bottom: 1px solid var(--line); }
  nav div { max-width: 1560px; margin: 0 auto; padding: 10px 32px; display: flex; gap: 8px; overflow-x: auto; }
  nav a { color: var(--dim); text-decoration: none; font-size: 13px; padding: 5px 12px; border-radius: 8px;
    white-space: nowrap; }
  nav a:hover { color: var(--text); background: var(--panel); }
  nav a::before { content: ""; display: inline-block; width: 7px; height: 7px; border-radius: 50%;
    margin-right: 8px; background: var(--line); }
  nav a.good::before { background: var(--good); }
  nav a.bad::before { background: var(--warn); }
  main { max-width: 1560px; margin: 0 auto; padding: 8px 32px 96px; }
  section { padding-top: 44px; scroll-margin-top: 40px; }
  section > header { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; margin-bottom: 18px; }
  .num { color: var(--dim); font-variant-numeric: tabular-nums; font-size: 14px; }
  h2 { margin: 0; font-size: 22px; letter-spacing: -.01em; }
  .meta { color: var(--dim); font-size: 13px; }
  .beats { display: grid; gap: 20px; grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); }
  .beat { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
  .beat.flagged { border-color: rgba(251, 191, 36, .55); }
  .frame { display: block; aspect-ratio: 16 / 9; background: #06070a; border-bottom: 1px solid var(--line); }
  .frame img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .frame.missing { display: grid; place-items: center; color: var(--dim); font-size: 13px; }
  .body { padding: 14px 16px 16px; }
  .say { margin: 10px 0 0; }
  .say.silent { color: var(--dim); font-style: italic; }
  .issues { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 6px; font-size: 13px; }
  section > .issues { margin: 0 0 18px; }
  .issues li { padding: 8px 10px; border-radius: 8px; background: rgba(251, 191, 36, .1); color: #fde9b0;
    overflow-wrap: anywhere; }
  .issues li.error { background: rgba(248, 113, 113, .12); color: #fecaca; }
  .issues b { text-transform: uppercase; font-size: 11px; letter-spacing: .06em; margin-right: 6px; }
  #zoom { position: fixed; inset: 0; z-index: 10; display: none; place-items: center; padding: 24px;
    background: rgba(4, 5, 8, .92); cursor: zoom-out; }
  #zoom.open { display: grid; }
  #zoom img { max-width: 100%; max-height: calc(100vh - 90px); border-radius: 8px; }
  #zoom span { position: fixed; bottom: 22px; left: 0; right: 0; text-align: center; color: var(--dim); font-size: 13px; }
  footer { color: var(--dim); font-size: 12px; text-align: center; padding-bottom: 40px; }
</style>
</head>
<body>
<div class="top">
  <h1>${escape(script.title ?? config.demo.id)}</h1>
  ${script.subtitle ? `<p>${escape(script.subtitle)}</p>` : ""}
  <div class="stats">
    <span><b>${script.scenes.length}</b> scenes</span>
    <span><b>${shots}</b> of <b>${beatCount}</b> beats captured</span>
    <span class="${issues ? "bad" : ""}"><b>${issues}</b> ${issues === 1 ? "problem" : "problems"}</span>
  </div>
</div>
<nav><div>${sections.map((s) => s.nav).join("")}</div></nav>
<main>
${sections.map((s) => s.html).join("\n")}
</main>
<footer>demo ${escape(config.demo.id)} · storyboard written ${escape(new Date().toLocaleString("en-GB"))}</footer>
<div id="zoom"><img alt=""><span></span></div>
<script>
  const frames = [...document.querySelectorAll("a.frame")];
  const zoom = document.getElementById("zoom");
  let at = -1;
  const show = (i) => {
    at = (i + frames.length) % frames.length;
    zoom.querySelector("img").src = frames[at].href;
    zoom.querySelector("span").textContent = frames[at].dataset.beat + "   ←  →  esc";
    zoom.classList.add("open");
  };
  frames.forEach((a, i) => a.addEventListener("click", (e) => { e.preventDefault(); show(i); }));
  zoom.addEventListener("click", () => zoom.classList.remove("open"));
  addEventListener("keydown", (e) => {
    if (!zoom.classList.contains("open")) return;
    if (e.key === "Escape") zoom.classList.remove("open");
    if (e.key === "ArrowRight") show(at + 1);
    if (e.key === "ArrowLeft") show(at - 1);
  });
</script>
</body>
</html>
`;

  const file = join(out, "storyboard.html");
  // Runs of different scenes may finish together; a rename never leaves a half-written page.
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, html);
  renameSync(tmp, file);
  return file;
}
