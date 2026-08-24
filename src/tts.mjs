import { createHash } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { rootPath } from "./config.mjs";
import { ffmpeg, probeDuration, run } from "./shell.mjs";

/** Hand-recorded lines are read from disk instead of synthesized; any of these will do. */
export const MANUAL_EXTENSIONS = [".wav", ".flac", ".aiff", ".m4a", ".mp3"];

export const manualDir = (config) =>
  rootPath(config.voice.manual?.dir ?? "voice/manual");

/** Source clip a beat should be read from, or null when it has not been recorded yet. */
export function manualClipFor(config, beatId) {
  for (const ext of MANUAL_EXTENSIONS) {
    const file = join(manualDir(config), `${beatId}${ext}`);
    if (existsSync(file)) return file;
  }
  return null;
}

const PROVIDERS = {
  elevenlabs: {
    envKey: "ELEVENLABS_API_KEY",
    fingerprint: (v) => [
      "elevenlabs",
      v.elevenlabs.voiceId,
      v.elevenlabs.modelId,
      v.elevenlabs.stability,
      v.elevenlabs.similarityBoost,
      v.elevenlabs.style,
    ],
    async synthesize(text, v, file) {
      const { voiceId, modelId, stability, similarityBoost, style } =
        v.elevenlabs;
      const res = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
        {
          method: "POST",
          headers: {
            "xi-api-key": process.env.ELEVENLABS_API_KEY,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            text,
            model_id: modelId,
            language_code: v.language.split("-")[0],
            voice_settings: {
              stability,
              similarity_boost: similarityBoost,
              style,
              use_speaker_boost: true,
            },
          }),
        },
      );
      if (!res.ok)
        throw new Error(
          `ElevenLabs ${res.status}: ${(await res.text()).slice(0, 400)}`,
        );
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    },
  },

  openai: {
    envKey: "OPENAI_API_KEY",
    fingerprint: (v) => [
      "openai",
      v.openai.model,
      v.openai.voice,
      v.openai.instructions,
    ],
    async synthesize(text, v, file) {
      const res = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: v.openai.model,
          voice: v.openai.voice,
          input: text,
          instructions: v.openai.instructions,
          response_format: "mp3",
        }),
      });
      if (!res.ok)
        throw new Error(
          `OpenAI TTS ${res.status}: ${(await res.text()).slice(0, 400)}`,
        );
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    },
  },

  azure: {
    envKey: "AZURE_SPEECH_KEY",
    fingerprint: (v) => ["azure", v.azure.voice, v.azure.region],
    async synthesize(text, v, file) {
      const ssml =
        `<speak version='1.0' xml:lang='${v.language}'>` +
        `<voice name='${v.azure.voice}'><prosody rate='0%'>${escapeXml(text)}</prosody></voice></speak>`;
      const res = await fetch(
        `https://${v.azure.region}.tts.speech.microsoft.com/cognitiveservices/v1`,
        {
          method: "POST",
          headers: {
            "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
          },
          body: ssml,
        },
      );
      if (!res.ok)
        throw new Error(
          `Azure TTS ${res.status}: ${(await res.text()).slice(0, 400)}`,
        );
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    },
  },

  say: {
    envKey: null,
    macOnly: true,
    fingerprint: (v) => ["say", v.say.voice, v.say.rate],
    async synthesize(text, v, file) {
      const aiff = `${file}.aiff`;
      await run("say", [
        "-v",
        v.say.voice,
        "-r",
        String(v.say.rate),
        "-o",
        aiff,
        text,
      ]);
      await ffmpeg([
        "-y",
        "-i",
        aiff,
        "-codec:a",
        "libmp3lame",
        "-q:a",
        "2",
        file,
      ]);
      rmSync(aiff, { force: true });
    },
  },

  manual: {
    envKey: null,
    manual: true,
    fingerprint: (v) => ["manual", v.manual?.dir ?? "voice/manual"],
    synthesize() {
      throw new Error("The manual provider reads clips from disk.");
    },
  },
};

const escapeXml = (s) =>
  s.replace(
    /[<>&'"]/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        "'": "&apos;",
        '"': "&quot;",
      })[c],
  );

export function resolveProvider(voiceConfig) {
  const requested = voiceConfig.provider;
  const provider = PROVIDERS[requested];
  if (!provider)
    throw new Error(
      `Unknown voice provider '${requested}'. Use one of: ${Object.keys(PROVIDERS).join(", ")}`,
    );
  if (provider.envKey && !process.env[provider.envKey]) {
    if (process.platform !== "darwin")
      throw new Error(
        `${provider.envKey} is not set, and the 'say' fallback only exists on macOS. ` +
          "Set the key in .env, or record the narration yourself with `pnpm run vo:record`.",
      );
    console.warn(
      `⚠️  ${provider.envKey} is not set — falling back to the macOS 'say' voice (draft quality).`,
    );
    return { name: "say", ...PROVIDERS.say };
  }
  return { name: requested, ...provider };
}

const keyFor = (provider, voiceConfig, text) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        ...provider.fingerprint(voiceConfig),
        voiceConfig.speed,
        text,
      ]),
    )
    .digest("hex")
    .slice(0, 16);

/**
 * Renders every line to an mp3 and returns a map of text -> { file, durationMs }.
 * Results are cached on disk by content hash, so re-recording after a script tweak only
 * re-synthesizes the lines that actually changed.
 */
export async function buildVoiceTrack(
  config,
  lines,
  { force = false, onProgress, allowTtsGaps = false } = {},
) {
  const voiceConfig = config.voice;
  const provider = resolveProvider(voiceConfig);
  if (provider.manual)
    return buildManualTrack(config, lines, {
      force,
      onProgress,
      allowTtsGaps,
    });
  mkdirSync(config.paths.audio, { recursive: true });

  const manifestFile = join(config.paths.audio, "manifest.json");
  const manifest =
    !force && existsSync(manifestFile)
      ? JSON.parse(readFileSync(manifestFile, "utf8"))
      : {};

  let index = 0;
  for (const line of lines) {
    index += 1;
    const key = keyFor(provider, voiceConfig, line.text);
    const file = join(config.paths.audio, `${key}.mp3`);
    if (manifest[key] && existsSync(file) && !force) {
      onProgress?.({
        index,
        total: lines.length,
        cached: true,
        text: line.text,
      });
      continue;
    }
    onProgress?.({
      index,
      total: lines.length,
      cached: false,
      text: line.text,
    });
    const raw = `${file}.raw.mp3`;
    await provider.synthesize(line.text, voiceConfig, raw);
    await postProcess(raw, file, voiceConfig.speed);
    rmSync(raw, { force: true });
    manifest[key] = {
      durationMs: await probeDuration(file),
      provider: provider.name,
      text: line.text,
    };
    writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
  }

  const byText = new Map();
  const byBeat = new Map();
  for (const line of lines) {
    const key = keyFor(provider, voiceConfig, line.text);
    const entry = {
      file: join(config.paths.audio, `${key}.mp3`),
      durationMs: manifest[key].durationMs,
    };
    byText.set(line.text, entry);
    byBeat.set(line.beatId, entry);
  }
  return { provider: provider.name, byText, byBeat };
}

// Two trim passes with a reverse in between, because `silenceremove` only ever trims the head.
// Without this a hand-recorded clip carries the gap between hitting record and starting to speak
// into the take, and that gap lands in the middle of the beat.
const CLEANUP_FILTER = [
  "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB:detection=peak",
  "areverse",
  "silenceremove=start_periods=1:start_silence=0.15:start_threshold=-45dB:detection=peak",
  "areverse",
  "loudnorm=I=-16:TP=-1.5:LRA=11",
].join(",");

/**
 * Builds the track from hand-recorded clips — one file per beat id. Levels are matched so a take
 * recorded across several sittings does not jump in volume from line to line, and the result is
 * downmixed to mono so a half-connected input never ends up in one ear only.
 */
async function buildManualTrack(
  config,
  lines,
  { force, onProgress, allowTtsGaps },
) {
  const sourceDir = manualDir(config);
  const outDir = join(config.paths.audio, "manual");
  mkdirSync(outDir, { recursive: true });

  const manifestFile = join(outDir, "manifest.json");
  const manifest =
    !force && existsSync(manifestFile)
      ? JSON.parse(readFileSync(manifestFile, "utf8"))
      : {};

  const byText = new Map();
  const byBeat = new Map();
  const missing = [];
  let index = 0;

  for (const line of lines) {
    index += 1;
    const source = manualClipFor(config, line.beatId);
    if (!source) {
      missing.push(line);
      continue;
    }
    const { mtimeMs, size } = statSync(source);
    const stamp = createHash("sha256")
      .update(JSON.stringify([source, mtimeMs, size, CLEANUP_FILTER]))
      .digest("hex")
      .slice(0, 16);
    const file = join(outDir, `${line.beatId}.mp3`);
    const cached =
      !force && manifest[line.beatId]?.stamp === stamp && existsSync(file);

    onProgress?.({ index, total: lines.length, cached, text: line.text });
    if (!cached) {
      const tmp = `${file}.tmp.mp3`;
      await ffmpeg([
        "-y",
        "-i",
        source,
        "-af",
        CLEANUP_FILTER,
        "-ac",
        "1",
        "-codec:a",
        "libmp3lame",
        "-q:a",
        "2",
        tmp,
      ]);
      renameSync(tmp, file);
      manifest[line.beatId] = {
        stamp,
        durationMs: await probeDuration(file),
        source,
        text: line.text,
      };
      writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
    }

    const entry = { file, durationMs: manifest[line.beatId].durationMs };
    byBeat.set(line.beatId, entry);
    byText.set(line.text, entry);
  }

  if (missing.length) {
    const list = missing
      .map((l) => `   ${l.beatId.padEnd(18)} ${l.text.slice(0, 62)}`)
      .join("\n");
    if (!allowTtsGaps)
      throw new Error(
        `${missing.length} of ${lines.length} narration clips are missing from ${sourceDir}:\n${list}\n\n` +
          "Record them with `pnpm run vo:record`, or pass --allow-tts-gaps to fill the gaps with " +
          "synthetic speech for a draft take.",
      );
    console.warn(
      `\n⚠️  ${missing.length} clips missing — filling them with synthetic speech. Draft only.\n${list}\n`,
    );
    const fallbackProvider = config.voice.manual?.fallbackProvider ?? "openai";
    const fallback = await buildVoiceTrack(
      { ...config, voice: { ...config.voice, provider: fallbackProvider } },
      missing,
      { onProgress },
    );
    for (const line of missing) {
      const entry = fallback.byBeat.get(line.beatId);
      if (!entry) continue;
      byBeat.set(line.beatId, entry);
      byText.set(line.text, entry);
    }
  }

  return { provider: "manual", byText, byBeat };
}

/** Loudness-normalise so every line sits at the same level, and apply the configured speed. */
async function postProcess(input, output, speed) {
  const filters = ["loudnorm=I=-16:TP=-1.5:LRA=11"];
  if (speed && speed !== 1)
    filters.push(`atempo=${Math.min(2, Math.max(0.5, speed))}`);
  const tmp = `${output}.tmp.mp3`;
  await ffmpeg([
    "-y",
    "-i",
    input,
    "-af",
    filters.join(","),
    "-codec:a",
    "libmp3lame",
    "-q:a",
    "2",
    tmp,
  ]);
  renameSync(tmp, output);
}
