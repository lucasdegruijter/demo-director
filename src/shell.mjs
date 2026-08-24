import { spawn } from "node:child_process";

export function run(cmd, args, { quiet = true, input } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, args, {
      stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d;
      if (!quiet) process.stdout.write(d);
    });
    child.stderr.on("data", (d) => {
      stderr += d;
      if (!quiet) process.stderr.write(d);
    });
    if (input) child.stdin.end(input);
    child.on("error", rejectPromise);
    child.on("close", (code) =>
      code === 0
        ? resolvePromise({ stdout, stderr })
        : rejectPromise(
            new Error(`${cmd} exited ${code}\n${stderr.slice(-4000)}`),
          ),
    );
  });
}

export const ffmpeg = (args, options) =>
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], options);

export async function probeDuration(file) {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    file,
  ]);
  return Math.round(parseFloat(stdout.trim()) * 1000);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
