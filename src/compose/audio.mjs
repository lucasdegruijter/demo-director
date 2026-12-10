import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { ffmpeg } from "../shell.mjs";
import { hash } from "./paint.mjs";

const RATE = 48000;
const STEREO = `aresample=${RATE},aformat=sample_fmts=fltp:channel_layouts=stereo`;
const samples = (ms) => Math.max(0, Math.round((ms / 1000) * RATE));

async function synth(cacheDir, name, source) {
  const file = join(cacheDir, `${name}-${hash(source)}.wav`);
  if (!existsSync(file))
    await ffmpeg(["-y", "-f", "lavfi", "-i", source, "-ar", String(RATE), "-ac", "2", file]);
  return file;
}

const whoosh = (cacheDir) =>
  synth(
    cacheDir,
    "whoosh",
    `anoisesrc=d=0.7:c=pink:r=${RATE}:a=0.9:seed=7,highpass=f=260,lowpass=f=2600,` +
      "volume='pow(sin(PI*t/0.7),2)':eval=frame,afade=t=out:st=0.6:d=0.1",
  );

const click = (cacheDir) =>
  synth(
    cacheDir,
    "click",
    `aevalsrc='0.6*sin(2*PI*2100*t)*exp(-t*150)+0.35*sin(2*PI*850*t)*exp(-t*90)':d=0.09:s=${RATE}`,
  );

function findMusic(config, theme) {
  const wanted = theme.music?.file;
  if (!wanted) return null;
  const candidates = isAbsolute(wanted)
    ? [wanted]
    : [join(config.paths.demo, wanted), join(config.paths.root, wanted)];
  const found = candidates.find((file) => existsSync(file));
  if (!found)
    console.warn(`⚠️  theme.music.file '${wanted}' not found — rendering without music.`);
  return found ?? null;
}

/** Mixes the whole soundtrack in one pass, placing every clip at its time on the final timeline. */
export async function mixSoundtrack(ctx, { spoken, whooshes, clicks, totalMs }, outFile) {
  const { theme, config, painter } = ctx;
  const total = (totalMs / 1000).toFixed(4);
  const inputs = ["-f", "lavfi", "-t", total, "-i", `anullsrc=channel_layout=stereo:sample_rate=${RATE}`];
  const filters = [];
  const buses = ["[0:a]"];
  let count = 1;

  const place = (label, atMs, out, volume = 1) =>
    filters.push(
      `${label}${STEREO},volume=${volume},adelay=delays=${samples(atMs)}S:all=1[${out}]`,
    );

  const scatter = (file, times, name, volume) => {
    if (!times.length) return;
    inputs.push("-i", file);
    const index = count++;
    const taps = times.map((_, i) => `[${name}s${i}]`);
    filters.push(`[${index}:a]asplit=${times.length}${taps.join("")}`);
    times.forEach((atMs, i) => place(taps[i], atMs, `${name}${i}`, volume));
    filters.push(
      `${times.map((_, i) => `[${name}${i}]`).join("")}amix=inputs=${times.length}:normalize=0:dropout_transition=0[${name}]`,
    );
    buses.push(`[${name}]`);
  };

  spoken.forEach((clip, i) => {
    inputs.push("-i", clip.file);
    place(`[${count++}:a]`, clip.atMs, `n${i}`);
  });
  const music = findMusic(config, theme);
  if (spoken.length) {
    filters.push(
      `${spoken.map((_, i) => `[n${i}]`).join("")}amix=inputs=${spoken.length}:normalize=0:dropout_transition=0` +
        `,apad=whole_dur=${total}` +
        (music && theme.music.duck ? ",asplit=2[voice][key]" : "[voice]"),
    );
    buses.push("[voice]");
  }

  if (theme.sound.whoosh)
    scatter(await whoosh(painter.cacheDir), whooshes, "w", theme.sound.whooshVolume);
  if (theme.sound.click)
    scatter(await click(painter.cacheDir), clicks, "k", theme.sound.clickVolume);

  if (music) {
    inputs.push("-stream_loop", "-1", "-i", music);
    const fade = Math.min(theme.music.fadeMs, totalMs / 3) / 1000;
    filters.push(
      `[${count++}:a]${STEREO},atrim=duration=${total},volume=${theme.music.volume},` +
        `afade=t=in:st=0:d=${fade},afade=t=out:st=${(totalMs / 1000 - fade).toFixed(4)}:d=${fade}[bed]`,
    );
    if (spoken.length && theme.music.duck) {
      filters.push(
        "[bed][key]sidechaincompress=threshold=0.03:ratio=6:attack=60:release=700:makeup=1[ducked]",
      );
      buses.push("[ducked]");
    } else buses.push("[bed]");
  }

  filters.push(
    `${buses.join("")}amix=inputs=${buses.length}:normalize=0:dropout_transition=0:duration=first,alimiter=limit=0.97:level=0[out]`,
  );
  await ffmpeg([
    "-y",
    ...inputs,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[out]",
    "-t",
    total,
    "-c:a",
    "pcm_s16le",
    outFile,
  ]);
  return outFile;
}
