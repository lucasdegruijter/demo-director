#!/usr/bin/env node
import { existsSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { loadScript, collectNarration, selectScenes } from "./scenes.mjs";
import { record, auth, readTimeline } from "./record.mjs";
import { render } from "./render.mjs";
import { buildVoiceTrack, resolveProvider } from "./tts.mjs";
import {
  writeSheet,
  checkClips,
  recordClips,
  verifyScriptDrift,
} from "./voiceover.mjs";
import { syncBoard, coverage } from "./board.mjs";
import { probe } from "./probe.mjs";
import { resolveAdapter } from "./adapters/index.mjs";
import { summarise, problems } from "./report.mjs";
import { newDemo, printDemos } from "./demos.mjs";
import { captureBackend } from "./capture.mjs";
import { run } from "./shell.mjs";

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const [key, inline] = token.slice(2).split("=");
      args[key] =
        inline ?? (argv[i + 1]?.startsWith("--") ? true : (argv[++i] ?? true));
    } else {
      args._.push(token);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0] ?? "help";

let config;
try {
  config = loadConfig({
    demo: typeof args.demo === "string" ? args.demo : undefined,
    overrides: args.env ? { target: { environment: args.env } } : {},
  });
} catch (error) {
  // These have to keep working before the first demo exists, or there is no way to make one.
  if (!["help", "demo:new", "demo:list"].includes(command)) {
    console.error(`\n❌ ${error.message}`);
    process.exit(1);
  }
}
if (config) {
  if (args.host) config.target.baseUrl = args.host;
  if (args["no-futurize"] && config.futurize) config.futurize.enabled = false;
  if (args.voice) config.voice.provider = args.voice;
  if (args.capture) config.capture.mode = args.capture;
}

const script = [
  "record",
  "render",
  "all",
  "voice",
  "vo:sheet",
  "vo:check",
  "vo:record",
  "coverage",
  "list",
].includes(command)
  ? loadScript(config, args.script)
  : null;

try {
  switch (command) {
    case "auth":
      await auth(config);
      break;

    case "probe":
      await probe(config);
      break;

    case "board": {
      const done = await syncBoard(config);
      console.log(
        `✅ ${done.length} Done items cached in out/board-items.json`,
      );
      break;
    }

    case "coverage": {
      const { board, missing, unknown } = coverage(config, script);
      console.log(`Board Done items: ${board.length}`);
      console.log(`Covered by the script: ${board.length - missing.length}`);
      if (missing.length) {
        console.log(`\n❌ Not shown anywhere in the demo (${missing.length}):`);
        for (const item of missing)
          console.log(`   #${item.number} ${item.repo}  ${item.title}`);
      }
      if (unknown.length)
        console.log(
          `\n⚠️  Referenced but not on the board: ${unknown.join(", ")}`,
        );
      break;
    }

    case "list": {
      const scenes = selectScenes(script, args.scenes);
      for (const scene of scenes) {
        console.log(
          `${scene.id.padEnd(24)} ${scene.beats.length} beats  ${scene.title}`,
        );
        if (args.verbose)
          for (const beat of scene.beats)
            console.log(`    ${beat.id}: ${beat.say}`);
      }
      break;
    }

    case "voice": {
      const lines = collectNarration(script);
      const words = lines.reduce(
        (sum, l) => sum + l.text.split(/\s+/).length,
        0,
      );
      console.log(
        `${lines.length} lines, ~${words} words (~${Math.round(words / 150)} min spoken)`,
      );
      await buildVoiceTrack(config, lines, {
        force: !!args.force,
        onProgress: ({ index, total, cached, text }) =>
          console.log(
            `  ${index}/${total} ${cached ? "cached " : "synth  "} ${text.slice(0, 80)}`,
          ),
      });
      console.log("✅ voice track ready");
      break;
    }

    case "vo:sheet": {
      const { file, lines, words } = writeSheet(config, script);
      console.log(
        `✅ ${file}\n   ${lines} regels, ~${words} woorden — opnemen kan met \`pnpm run vo:record\``,
      );
      break;
    }

    case "vo:check": {
      const report = await checkClips(config, script);
      const spoken = report.present.reduce((s, c) => s + c.durationMs, 0);
      console.log(
        `${report.present.length}/${report.total} clips in ${report.dir} ` +
          `(${Math.round(spoken / 60000)} min ingesproken)`,
      );
      if (report.missing.length) {
        console.log(`\n❌ Nog niet opgenomen (${report.missing.length}):`);
        for (const line of report.missing)
          console.log(`   ${line.beatId.padEnd(18)} ${line.text.slice(0, 62)}`);
      }
      if (report.drifted.length) {
        console.log(
          `\n⚠️  Tekst gewijzigd ná de opname (${report.drifted.length}) — opnieuw inspreken:`,
        );
        for (const line of report.drifted) {
          console.log(`   ${line.beatId}`);
          console.log(`     opgenomen: ${line.recordedText.slice(0, 70)}`);
          console.log(`     script:    ${line.text.slice(0, 70)}`);
        }
      }
      if (report.orphans.length)
        console.log(
          `\n⚠️  Bestanden zonder beat: ${report.orphans.join(", ")}`,
        );
      if (!report.missing.length && !report.drifted.length)
        console.log("\n✅ alle regels zijn ingesproken en actueel");
      else process.exitCode = 1;
      break;
    }

    case "vo:record":
      await recordClips(config, script, {
        device: typeof args.device === "string" ? args.device : undefined,
        from: typeof args.from === "string" ? args.from : undefined,
        scenes: args.scenes,
        force: !!args.force,
      });
      break;

    case "record": {
      guardDrift();
      const timeline = await record(config, script, {
        scenes: args.scenes,
        strict: !!args.strict,
        dryRun: !!args["dry-run"],
        allowTtsGaps: !!args["allow-tts-gaps"],
      });
      if (!timeline.dryRun) {
        console.log(
          "\n✅ recording done — run `pnpm run render` to produce the final video.",
        );
        break;
      }
      console.log("\n✅ dry run done — no video was captured.");
      console.log(summarise(timeline.dryRun));
      const bad = problems(timeline.dryRun.report);
      for (const p of bad.slice(0, 20))
        console.log(
          `   ${p.status === "error" ? "❌" : "⚠️ "} ${p.beat ?? p.scene} ${p.type}` +
            `${p.target ? ` → ${p.target}` : ""}: ${p.message}`,
        );
      if (bad.length > 20) console.log(`   … and ${bad.length - 20} more`);
      // An agent iterating on a script needs a verdict it cannot misread, not console output.
      if (args["fail-on-warn"] && !timeline.dryRun.report.clean)
        process.exitCode = 1;
      break;
    }

    case "render": {
      const timeline = readTimeline(config);
      const order = (
        args.scenes
          ? String(args.scenes).split(",")
          : script.scenes.map((s) => s.id)
      ).map((s) => s.trim());
      const file = await render(config, timeline, { order });
      console.log(`\n✅ ${file}`);
      break;
    }

    case "all": {
      guardDrift();
      const timeline = await record(config, script, {
        scenes: args.scenes,
        strict: !!args.strict,
        allowTtsGaps: !!args["allow-tts-gaps"],
      });
      const order = script.scenes
        .map((s) => s.id)
        .filter((id) => timeline.scenes[id]);
      const file = await render(config, timeline, { order });
      console.log(`\n✅ ${file}`);
      break;
    }

    case "doctor":
      await doctor();
      break;

    case "demo:list":
      printDemos(config?.demo.id);
      break;

    case "demo:new": {
      const id = args._[1];
      if (!id)
        throw new Error(
          "Give the demo an id: `pnpm run demo:new checkout-flow`.",
        );
      const made = newDemo(id, {
        title: typeof args.title === "string" ? args.title : undefined,
      });
      console.log(`✅ created demos/${made.id}

Next:
  1. point demos/${made.id}/demo.yaml at the app
  2. write the scenes in demos/${made.id}/scenes.yaml
  3. pnpm run record --demo ${made.id} --dry-run --headed --fail-on-warn`);
      break;
    }

    default:
      console.log(`demo-director — scripted, narrated screen demos

  pnpm run demo:new <id>          scaffold a new demo under demos/
  pnpm run demo:list              which demos this repo holds
  pnpm run doctor                 check local prerequisites
  pnpm run auth                   log in once and store the session
  pnpm run probe                  alt-click elements to get scene selectors
  pnpm run board                  cache the Done items of the demo's GitHub project
  pnpm run coverage               which board items the script does/doesn't show
  pnpm run voice [--force]        synthesize the voice-over
  pnpm run vo:sheet               write the read-aloud sheet for a human voice-over
  pnpm run vo:record              record the narration yourself, clip per beat
  pnpm run vo:check               which clips are missing or out of date
  pnpm run record [--scenes a,b]  drive the app and capture video
  pnpm run render [--scenes a,b]  mux voice-over + stitch the final cut
  pnpm run demo                   record + render in one go

  Every command works on one demo under demos/. Pick it with --demo <id>, or set
  "demo" in config.local.json. With only one demo present it is used automatically.

  flags: --demo <id> --script <file> --env <code> --host <url> --voice <provider>
         --capture screen|playwright --headed --no-futurize --strict
         --dry-run          walk the script at real speed without capturing
         --fail-on-warn     exit non-zero unless the dry run is clean
         --allow-tts-gaps   fill missing hand-recorded clips with synthetic speech
         --device <name>    audio input for vo:record (see doctor)

  A dry run also writes demos/<id>/out/dryrun.json: every action it attempted and
  what became of it. That, not the console, is the thing to read when a script breaks.

  docs/commands.md has the full list. AGENTS.md is the workflow for an agent.`);
  }
} catch (error) {
  console.error(`\n❌ ${error.message}`);
  process.exitCode = 1;
}

/** Beat ids are positional, so an inserted beat silently re-points every clip after it. */
function guardDrift() {
  if (config.voice.provider !== "manual" || args["allow-tts-gaps"]) return;
  const drifted = verifyScriptDrift(config, script);
  if (!drifted.length) return;
  throw new Error(
    `${drifted.length} recorded clips belong to an older version of the script ` +
      `(${drifted.map((d) => d.beatId).join(", ")}).\n` +
      "Run `pnpm run vo:check` to see the differences and re-record them, " +
      "or pass --allow-tts-gaps to record a draft anyway.",
  );
}

async function doctor() {
  const checks = [];
  const has = async (cmd, cmdArgs = ["-version"]) => {
    try {
      await run(cmd, cmdArgs);
      return true;
    } catch {
      return false;
    }
  };
  checks.push(["ffmpeg", await has("ffmpeg")]);
  checks.push(["ffprobe", await has("ffprobe", ["-version"])]);
  checks.push(["gh", await has("gh", ["--version"])]);
  checks.push(["session stored", existsSync(config.paths.stateFile)]);

  const hints = [];
  for (const [label, ok, hint] of await (
    await resolveAdapter(config)
  ).doctorChecks(
    config,
  )) {
    checks.push([label, ok]);
    if (!ok && hint) hints.push(hint);
  }

  let host = false;
  try {
    host = !!(await fetch(config.target.startUrl, { redirect: "manual" }));
  } catch {
    host = false;
  }
  checks.push([`hosted env reachable (${config.target.startUrl})`, host]);

  const provider = resolveProvider(config.voice);
  checks.push([`voice provider '${provider.name}'`, true]);

  for (const [label, ok] of checks) console.log(`${ok ? "✅" : "❌"} ${label}`);
  console.log(`ℹ️  screen capture backend: ${captureBackend}`);
  if (provider.manual) {
    const report = await checkClips(config, loadScript(config, args.script));
    console.log(
      `${report.missing.length || report.drifted.length ? "❌" : "✅"} ` +
        `voice-over clips: ${report.present.length}/${report.total} present` +
        (report.drifted.length ? `, ${report.drifted.length} outdated` : ""),
    );
  }
  for (const hint of hints) console.log(`\n💡 ${hint}`);
}
