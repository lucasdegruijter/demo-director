import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { extname, join } from "node:path";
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

/** The Enter that stops the take is audible in it, so drop the last fraction of a second. */
async function trimTail(file, trimMs) {
  const duration = await probeDuration(file).catch(() => 0);
  const keepMs = duration - trimMs;
  if (!trimMs || keepMs < 300) return duration;
  const trimmed = `${file}.trim.wav`;
  try {
    await run("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      file,
      "-t",
      (keepMs / 1000).toFixed(3),
      // Stream copy would cut on a packet boundary; re-encoding PCM to PCM is lossless and exact.
      "-c:a",
      "pcm_s16le",
      trimmed,
    ]);
    renameSync(trimmed, file);
    return keepMs;
  } catch {
    return duration;
  }
}

const SILENT_PEAK_DB = -60;

async function peakDb(file) {
  const out = await new Promise((resolvePromise) => {
    let stderr = "";
    const child = spawn("ffmpeg", [
      "-hide_banner",
      "-i",
      file,
      "-af",
      "volumedetect",
      "-f",
      "null",
      "-",
    ]);
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", () => resolvePromise(stderr));
    child.on("error", () => resolvePromise(""));
  });
  const match = out.match(/max_volume:\s*(-?[\d.]+|-inf) dB/);
  if (!match) return 0;
  return match[1] === "-inf" ? -Infinity : Number(match[1]);
}

/**
 * Reads one keystroke, so a take is started, kept or redone without an extra Enter. Returns the
 * lowercased character, or "" for Enter. Falls back to line input when stdin is not a terminal.
 */
function pressKey(prompt) {
  return new Promise((resolve) => {
    stdout.write(prompt);
    const raw = Boolean(stdin.isTTY);
    if (raw) stdin.setRawMode(true);
    stdin.resume();
    stdin.once("data", (buffer) => {
      if (raw) stdin.setRawMode(false);
      stdin.pause();
      const input = buffer.toString("utf8");
      // Raw mode swallows Ctrl+C, so the only way out of a long session is to handle it here.
      if (input === "\u0003") {
        stdout.write("^C\n");
        process.exit(130);
      }
      const key = /^[\r\n]/.test(input) ? "" : input.trim().toLowerCase()[0];
      stdout.write(`${key ?? ""}\n`);
      resolve(key ?? "");
    });
  });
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
  const input = device ?? config.voice.manual?.inputDevice;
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

  // Already recorded lines stay in the list rather than being filtered out, so `b` can walk back
  // into a take from an earlier session; the session just starts at the first one still missing.
  const firstMissing = lines.findIndex((l) => !manualClipFor(config, l.beatId));
  if (!lines.length || (firstMissing < 0 && !force && !from)) {
    console.log(
      "✅ Every requested line is already recorded. Use --force to redo them.",
    );
    return;
  }
  let index = force || from ? 0 : Math.max(0, firstMissing);

  const manifest = readManifest(config);
  console.log(
    `\n🎙  ${lines.length} regels · invoer '${input}'\n` +
      "   Eén toets is genoeg: [Enter] start en stopt de opname · r = opnieuw · p = afspelen\n" +
      "   b = terug naar de vorige regel · s = overslaan · q = stoppen\n",
  );

  let stopped = false;
  while (index < lines.length && !stopped) {
    const line = lines[index];
    const existing = manualClipFor(config, line.beatId);
    console.log(
      `\n──────── ${index + 1}/${lines.length}  ${line.beatId}${existing ? " · al opgenomen" : ""} ────────`,
    );
    console.log(`\n${line.text}\n`);

    const answer = await pressKey(
      "[Enter] opnemen · b = vorige · p = afspelen · s = overslaan · q = stoppen > ",
    );
    if (answer === "q") break;
    if (answer === "s") {
      index += 1;
      continue;
    }
    if (answer === "b") {
      index = Math.max(0, index - 1);
      continue;
    }
    if (answer === "p") {
      if (existing) await play(existing);
      else console.log("   nog niets opgenomen voor deze regel.");
      continue;
    }

    const file = join(dir, `${line.beatId}.wav`);
    let keep = false;
    let failed = false;
    while (!keep && !stopped && !failed) {
      const session = startClipRecording(input, file);
      await pressKey("⏺  opnemen… [Enter] stoppen > ");
      const stderr = await session.stop();
      if (!existsSync(file)) {
        console.log(`❌ opname mislukt: ${stderr.trim().slice(-400)}`);
        failed = true;
        break;
      }
      const durationMs = await trimTail(
        file,
        config.voice.manual?.trimTailMs ?? 0,
      );
      console.log(`   ${(durationMs / 1000).toFixed(1)}s`);
      if ((await peakDb(file)) < SILENT_PEAK_DB)
        console.log(
          `⚠️  deze opname is stil — neemt '${input}' wel je microfoon op? ` +
            "Kies een andere met --device of voice.manual.inputDevice.",
        );
      await play(file);

      let retake = false;
      while (!keep && !retake && !stopped) {
        const verdict = await pressKey(
          "[Enter] houden · r = opnieuw · p = afspelen · q = stoppen > ",
        );
        if (verdict === "p") await play(file);
        else if (verdict === "r") retake = true;
        else if (verdict === "q") stopped = true;
        else keep = true;
      }
    }

    if ((keep || stopped) && existsSync(file)) {
      manifest[line.beatId] = { hash: textHash(line.text), text: line.text };
      writeManifest(config, manifest);
    }
    if (keep || failed) index += 1;
  }
  if (stopped) console.log("\n⏹  gestopt.");

  console.log("\n✅ klaar — controleer met `pnpm run vo:check`.");
}
