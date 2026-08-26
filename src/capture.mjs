import { spawn } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeDuration, run, sleep } from "./shell.mjs";

const IS_WINDOWS = process.platform === "win32";

export const captureBackend = IS_WINDOWS ? "gdigrab" : "avfoundation";

/** avfoundation exposes screens as extra "video devices"; find the index of the main one. */
async function findScreenDevice() {
  // gdigrab addresses the desktop by name, so there is nothing to enumerate.
  if (IS_WINDOWS) return "desktop";
  const stderr = await new Promise((resolvePromise) => {
    const child = spawn("ffmpeg", [
      "-hide_banner",
      "-f",
      "avfoundation",
      "-list_devices",
      "true",
      "-i",
      "",
    ]);
    let buffer = "";
    child.stderr.on("data", (d) => (buffer += d));
    child.on("close", () => resolvePromise(buffer));
    child.on("error", () => resolvePromise(""));
  });
  const match = stderr.match(/\[(\d+)\]\s+Capture screen 0/i);
  if (!match)
    throw new Error(
      `No "Capture screen 0" avfoundation device found.\n${stderr.slice(-1500)}`,
    );
  return match[1];
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
/** Offsets, unlike sizes, are legitimately 0 once the window is maximized to the screen corner. */
const evenOffset = (n) => Math.max(0, Math.round(n / 2) * 2);

/**
 * ffmpeg input arguments for grabbing the screen. gdigrab crops at the source when a rect is
 * given; avfoundation cannot, so there the crop happens in a filter on the output side.
 */
function screenInputArgs({ device, fps, cursor, clicks, rect }) {
  if (IS_WINDOWS) {
    const args = [
      "-f",
      "gdigrab",
      "-draw_mouse",
      cursor ? "1" : "0",
      "-framerate",
      String(fps),
    ];
    if (rect)
      args.push(
        "-offset_x",
        String(rect.x),
        "-offset_y",
        String(rect.y),
        "-video_size",
        `${rect.w}x${rect.h}`,
      );
    args.push("-i", "desktop");
    return args;
  }
  return [
    "-f",
    "avfoundation",
    "-capture_cursor",
    cursor ? "1" : "0",
    "-capture_mouse_clicks",
    clicks ? "1" : "0",
    // The screen device offers only uyvy422/yuyv422/nv12/0rgb/bgr0; without this ffmpeg asks for
    // yuv420p and the input fails outright. Conversion to yuv420p happens on the output side.
    "-pixel_format",
    "bgr0",
    "-framerate",
    String(fps),
    "-i",
    `${device}:none`,
  ];
}

let scalePromise = null;

/**
 * Captured pixels per CSS pixel. This is *not* devicePixelRatio: on a scaled Retina display
 * avfoundation records the panel's native resolution while the browser reports logical points,
 * so the two differ (e.g. 3456 native / 1800 logical = 1.92, not 2) and the crop drifts.
 * Windows display scaling causes the same mismatch, so the measurement is shared.
 */
async function measureCaptureScale(page) {
  const device = await findScreenDevice();
  const probeFile = join(tmpdir(), `demo-capture-scale-${process.pid}.png`);
  await run("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    ...screenInputArgs({ device, fps: 30, cursor: false, clicks: false }),
    "-frames:v",
    "1",
    probeFile,
  ]);
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0",
    probeFile,
  ]);
  const [nativeW, nativeH] = stdout.trim().split(",").map(Number);
  const screen = await page.evaluate(() => ({
    w: window.screen.width,
    h: window.screen.height,
  }));
  const scale = nativeW / screen.w;
  console.log(
    `   screen ${screen.w}x${screen.h} pt → ${nativeW}x${nativeH} px (scale ${scale.toFixed(3)})`,
  );
  return { scale, nativeW, nativeH };
}

/**

 * Warps the real OS pointer out of the browser window. Playwright drives the page through CDP
 * without touching the physical mouse, so whatever element it happens to rest on keeps its hover
 * state — and its tooltip — pinned on screen for the whole take.
 */
export async function parkRealPointer(page) {
  const screen = await page.evaluate(() => ({
    w: window.screen.width,
    h: window.screen.height,
  }));
  const x = screen.w - 2;
  const y = screen.h - 2;
  if (IS_WINDOWS) {
    await run("powershell", [
      "-NoProfile",
      "-Command",
      `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x}, ${y})`,
    ]).catch(() => {});
    return;
  }
  await run("osascript", [
    "-l",
    "JavaScript",
    "-e",
    `ObjC.import('CoreGraphics'); $.CGWarpMouseCursorPosition({x:${x}, y:${y}})`,
  ]).catch(() => {});
}

/** Screen-space rectangle of the page viewport, in captured pixels. */
export async function viewportRect(page) {
  scalePromise ??= measureCaptureScale(page);
  const { scale, nativeW, nativeH } = await scalePromise;

  const r = await page.evaluate(() => ({
    x: window.screenX,
    y: window.screenY + (window.outerHeight - window.innerHeight),
    w: window.innerWidth,
    h: window.innerHeight,
    dpr: window.devicePixelRatio,
  }));

  const rect = {
    x: evenOffset(r.x * scale),
    y: evenOffset(r.y * scale),
    w: even(r.w * scale),
    h: even(r.h * scale),
  };
  // ffmpeg errors out if the crop window leaves the frame, so clamp it to the captured screen.
  rect.w = even(Math.min(rect.w, nativeW - rect.x));
  rect.h = even(Math.min(rect.h, nativeH - rect.y));
  return { ...rect, css: r };
}

/**
 * Records the browser viewport region of the physical screen. This keeps the real cursor in frame
 * (Playwright's own video recorder never draws one) and captures at native resolution.
 * On macOS this requires Screen Recording permission for the process that launches ffmpeg.
 */
export async function startScreenRecording(config, rect, outFile) {
  mkdirSync(config.paths.segments, { recursive: true });
  const device = await findScreenDevice();
  const { fps, crf, preset, captureCursor, captureClicks } = config.capture;

  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    ...screenInputArgs({
      device,
      fps,
      cursor: captureCursor,
      clicks: captureClicks,
      rect,
    }),
    ...(IS_WINDOWS
      ? []
      : ["-vf", `crop=${rect.w}:${rect.h}:${rect.x}:${rect.y}`]),
    "-r",
    String(fps),
    "-c:v",
    "libx264",
    "-preset",
    preset,
    "-crf",
    String(crf),
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    outFile,
  ];

  const child = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));

  const exited = new Promise((resolvePromise) =>
    child.on("close", (code) => resolvePromise(code)),
  );
  child.on("error", (e) => {
    stderr += `\n${e.message}`;
  });

  await sleep(config.capture.leadInMs);
  if (child.exitCode !== null) {
    const hint = IS_WINDOWS
      ? "On Windows this usually means the requested crop leaves the virtual desktop, or another " +
        "process holds the display in exclusive full-screen mode."
      : "On macOS this is almost always a missing Screen Recording permission: " +
        "System Settings → Privacy & Security → Screen & System Audio Recording → allow the terminal (or VS Code) that runs this tool, then restart it.";
    throw new Error(
      `ffmpeg screen capture failed to start.\n${stderr.slice(-1500)}\n\n${hint}`,
    );
  }

  const startedAt = Date.now();
  return {
    startedAt,
    outFile,
    async stop() {
      await sleep(config.capture.tailMs);
      child.stdin.write("q");
      child.stdin.end();
      const code = await Promise.race([
        exited,
        sleep(8000).then(() => "timeout"),
      ]);
      if (code === "timeout") child.kill("SIGINT");
      await Promise.race([exited, sleep(4000)]);
      if (stderr.trim())
        console.warn(`   ffmpeg: ${stderr.trim().slice(-500)}`);

      if (!existsSync(outFile) || statSync(outFile).size < 1024) {
        throw new Error(
          `screen capture produced no usable file (${outFile}).\n${stderr.slice(-1500)}`,
        );
      }
      const duration = await probeDuration(outFile).catch(() => 0);
      if (duration < 500) {
        throw new Error(
          `screen capture produced only ${duration}ms of video (${outFile}).\n${stderr.slice(-1500)}`,
        );
      }
      return outFile;
    },
  };
}

/**
 * gdigrab keeps writing frames after Windows blanks the display, but they are black, so the run has
 * to tell Windows it is busy. ES_CONTINUOUS is bound to the thread that sets it, which is why this
 * runs in a helper process: killing it is what releases the request.
 */
export function keepDisplayAwake() {
  if (!IS_WINDOWS) return { release() {} };
  const script = [
    "Add-Type -Name Power -Namespace Demo -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint flags);'",
    // ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED, as a literal because Windows
    // PowerShell reads 0x80000000 as a negative Int32 and then refuses to pass it as a uint.
    "[void][Demo.Power]::SetThreadExecutionState([uint32]2147483651)",
    "while ($true) { Start-Sleep -Seconds 30 }",
  ].join("; ");
  const child = spawn(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    { stdio: "ignore", windowsHide: true },
  );
  let failed = false;
  child.on("error", (e) => {
    failed = true;
    console.warn(
      `   could not hold the display awake (${e.message}) — turn off the screen saver and display timeout by hand.`,
    );
  });
  return {
    release() {
      if (!failed) child.kill();
    },
  };
}

export function segmentPath(config, sceneId, take = 1) {
  return join(
    config.paths.segments,
    take > 1 ? `${sceneId}.take${take}.mp4` : `${sceneId}.mp4`,
  );
}
