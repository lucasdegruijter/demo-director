import { run } from "../shell.mjs";

/** Width, height and length of a video file. */
export async function probeVideo(file) {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height:format=duration",
    "-of",
    "json",
    file,
  ]);
  const info = JSON.parse(stdout);
  return {
    width: info.streams[0].width,
    height: info.streams[0].height,
    durationMs: Math.round(parseFloat(info.format.duration) * 1000),
  };
}

/** Milliseconds as the seconds ffmpeg takes. */
export const seconds = (ms) => (ms / 1000).toFixed(4);

/** Encoder arguments for a cached clip of exactly `frames` frames. */
export const intermediateVideo = (fps, frames) => [
  "-frames:v",
  String(frames),
  "-r",
  String(fps),
  "-an",
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-crf",
  "14",
  "-pix_fmt",
  "yuv420p",
  "-colorspace",
  "bt709",
  "-color_primaries",
  "bt709",
  "-color_trc",
  "bt709",
];
