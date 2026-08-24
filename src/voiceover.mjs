import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { extname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { MANUAL_EXTENSIONS, manualClipFor, manualDir } from "./tts.mjs";
import { collectNarration } from "./scenes.mjs";
import { probeDuration, run } from "./shell.mjs";

const IS_WINDOWS = process.platform === "win32";
const IS_MAC = process.platform === "darwin";

const textHash = (text) =>
  createHash("sha256").update(text).digest("hex").slice(0, 12);

const manifestFile = (config) => join(manualDir(config), "manifest.json");

function readManifest(config) {
  const file = manifestFile(config);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

function writeManifest(config, manifest) {
  mkdirSync(manualDir(config), { recursive: true });
  writeFileSync(manifestFile(config), JSON.stringify(manifest, null, 2));
}

/** Beat ids are positional, so a beat inserted mid-scene silently re-points every later clip. */
export function verifyScriptDrift(config, script) {
  const manifest = readManifest(config);
  if (!Object.keys(manifest).length) return [];
  const drifted = [];
  for (const line of collectNarration(script)) {
    const recorded = manifest[line.beatId];
    if (!recorded || !manualClipFor(config, line.beatId)) continue;
    if (recorded.hash !== textHash(line.text))
      drifted.push({ ...line, recordedText: recorded.text });
  }
  return drifted;
}

export function writeSheet(config, script) {
  const lines = collectNarration(script);
  const dir = manualDir(config);
  mkdirSync(dir, { recursive: true });

  const titles = new Map(script.scenes.map((s) => [s.id, s.title]));
  const words = lines.reduce((sum, l) => sum + l.text.split(/\s+/).length, 0);

  const out = [
    `# Voice-over script — ${script.title}`,
    "",
    `${lines.length} regels · ~${words} woorden · ~${Math.round(words / 140)} min spreektijd`,
    "",
    "Neem elke regel op als los bestand in `" +
      dir +
      "`. De bestandsnaam is het beat-id, de extensie mag " +
      MANUAL_EXTENSIONS.join(", ") +
      " zijn.",
    "",
    "Makkelijker gaat het met `pnpm run vo:record`: die leest de regel voor je uit, neemt op en",
    "schrijft meteen de goede bestandsnaam. Controleer achteraf met `pnpm run vo:check`.",
    "",
  ];

  let currentScene = null;
  const manifest = readManifest(config);
  for (const line of lines) {
    if (line.sceneId !== currentScene) {
      currentScene = line.sceneId;
      out.push("", `## ${titles.get(line.sceneId) ?? line.sceneId}`, "");
    }
    out.push(`### ${line.beatId}.wav`, "", line.text, "");
    manifest[line.beatId] = { hash: textHash(line.text), text: line.text };
  }

  writeManifest(config, manifest);
  const file = join(config.paths.out, "voiceover-script.md");
  mkdirSync(config.paths.out, { recursive: true });
  writeFileSync(file, out.join("\n"));
  return { file, lines: lines.length, words };
}

export async function checkClips(config, script) {
  const lines = collectNarration(script);
  const dir = manualDir(config);
  const drifted = verifyScriptDrift(config, script);
  const missing = [];
  const present = [];

  for (const line of lines) {
    const source = manualClipFor(config, line.beatId);
    if (!source) {
      missing.push(line);
      continue;
    }
    present.push({
      ...line,
      source,
      durationMs: await probeDuration(source).catch(() => 0),
    });
  }

  const known = new Set(lines.map((l) => l.beatId));
  const orphans = existsSync(dir)
    ? readdirSync(dir).filter(
        (f) =>
          MANUAL_EXTENSIONS.includes(extname(f).toLowerCase()) &&
          !known.has(f.slice(0, -extname(f).length)),
      )
    : [];

  return { dir, total: lines.length, present, missing, orphans, drifted };
}

async function listInputDevices() {
  const capture = (args) =>
    new Promise((resolvePromise) => {
      const child = spawn("ffmpeg", ["-hide_banner", ...args]);
      let buffer = "";
      child.stderr.on("data", (d) => (buffer += d));
      child.on("close", () => resolvePromise(buffer));
      child.on("error", () => resolvePromise(""));
    });

  if (IS_WINDOWS) {
    const out = await capture([
      "-list_devices",
      "true",
      "-f",
      "dshow",
      "-i",
      "dummy",
    ]);
    return [...out.matchAll(/"([^"]+)"\s*\(audio\)/g)].map((m) => m[1]);
  }
  const out = await capture([
    "-f",
    "avfoundation",
    "-list_devices",
    "true",
    "-i",
    "",
  ]);
  const audio = out.split(/AVFoundation audio devices:/)[1] ?? "";
  return [...audio.matchAll(/\[(\d+)\]\s+(.+)/g)].map(
    (m) => `${m[1]}: ${m[2].trim()}`,
  );
}

function audioInputArgs(device) {
  if (IS_WINDOWS) return ["-f", "dshow", "-i", `audio=${device}`];
  return ["-f", "avfoundation", "-i", `:${device}`];
}

function startClipRecording(device, file) {
  const child = spawn(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      ...audioInputArgs(device),
      "-ac",
      "1",
      "-ar",
      "48000",
      "-c:a",
      "pcm_s16le",
      file,
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((r) => child.on("close", r));
  child.on("error", (e) => (stderr += `\n${e.message}`));
  return {
    child,
    async stop() {
      child.stdin.write("q");
      child.stdin.end();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 4000))]);
      if (child.exitCode === null) child.kill("SIGINT");
      await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
      return stderr;
    },
  };
}

async function play(file) {
  try {
    await run("ffplay", ["-autoexit", "-nodisp", "-loglevel", "error", file]);
    return;
  } catch {
    // ffplay is not part of every ffmpeg build.
  }
  if (IS_MAC) return void (await run("afplay", [file]).catch(() => {}));
  if (IS_WINDOWS)
    return void (await run("powershell", [
      "-NoProfile",
      "-Command",
      `(New-Object Media.SoundPlayer '${file.replace(/'/g, "''")}').PlaySync()`,
    ]).catch(() => {}));
}

/**
 * Reads every line out loud one at a time and writes the take straight to the filename the manual
 * provider expects, so the ~46 clips never have to be renamed by hand.
 */
export async function recordClips(
  config,
  script,
  { device, from, scenes, force = false } = {},
) {
  const input =
    device ?? config.voice.manual?.inputDevice ?? (IS_WINDOWS ? null : "0");
  if (!input) {
    const devices = await listInputDevices();
    throw new Error(
      "No audio input device configured. Set voice.manual.inputDevice in config.local.json " +
        "or pass --device.\n\nAvailable:\n" +
        (devices.length
          ? devices.map((d) => `   ${d}`).join("\n")
          : "   (none found)"),
    );
  }

  const dir = manualDir(config);
  mkdirSync(dir, { recursive: true });
  const wanted = scenes
    ? new Set(
        String(scenes)
          .split(",")
          .map((s) => s.trim()),
      )
    : null;

  let lines = collectNarration(script);
  if (wanted) lines = lines.filter((l) => wanted.has(l.sceneId));
  if (from) {
    const start = lines.findIndex((l) => l.beatId === from);
    if (start < 0) throw new Error(`Unknown beat id '${from}'.`);
    lines = lines.slice(start);
  }
  if (!force) lines = lines.filter((l) => !manualClipFor(config, l.beatId));

  if (!lines.length) {
    console.log(
      "✅ Every requested line is already recorded. Use --force to redo them.",
    );
    return;
  }

  const manifest = readManifest(config);
  const rl = createInterface({ input: stdin, output: stdout });
  console.log(
    `\n🎙  ${lines.length} regels · invoer '${input}'\n` +
      "   [Enter] start en stopt de opname · r = opnieuw · p = afspelen · s = overslaan · q = stoppen\n",
  );

  try {
    for (const [i, line] of lines.entries()) {
      console.log(
        `\n──────── ${i + 1}/${lines.length}  ${line.beatId} ────────`,
      );
      console.log(`\n${line.text}\n`);

      const answer = (await rl.question("[Enter] opnemen > "))
        .trim()
        .toLowerCase();
      if (answer === "q") break;
      if (answer === "s") continue;

      const file = join(dir, `${line.beatId}.wav`);
      let keep = false;
      let stopped = false;
      while (!keep && !stopped) {
        const session = startClipRecording(input, file);
        await rl.question("⏺  opnemen… [Enter] stoppen > ");
        const stderr = await session.stop();
        if (!existsSync(file)) {
          console.log(`❌ opname mislukt: ${stderr.trim().slice(-400)}`);
          break;
        }
        const durationMs = await probeDuration(file).catch(() => 0);
        console.log(`   ${(durationMs / 1000).toFixed(1)}s`);
        await play(file);

        let retake = false;
        while (!keep && !retake && !stopped) {
          const verdict = (
            await rl.question(
              "[Enter] houden · r = opnieuw · p = afspelen · q = stoppen > ",
            )
          )
            .trim()
            .toLowerCase();
          if (verdict === "p") await play(file);
          else if (verdict === "r") retake = true;
          else if (verdict === "q") stopped = true;
          else keep = true;
        }
      }

      if (keep || stopped) {
        manifest[line.beatId] = { hash: textHash(line.text), text: line.text };
        writeManifest(config, manifest);
      }
      if (stopped) {
        console.log("\n⏹  gestopt.");
        break;
      }
    }
  } finally {
    rl.close();
  }

  console.log("\n✅ klaar — controleer met `pnpm run vo:check`.");
}
