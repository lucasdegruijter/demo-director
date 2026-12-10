import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeDuration, run, sleep } from "./shell.mjs";

const IS_WINDOWS = process.platform === "win32";

export const captureBackend = IS_WINDOWS ? "gdigrab" : "avfoundation";

/** Video pixels per CSS pixel that `--capture playwright` records at. */
export const screencastScale = (config) =>
  Math.max(1, Number(config.capture.screencastScale ?? 2));

const SCREEN_HINT = IS_WINDOWS
  ? "On Windows this usually means the requested crop leaves the virtual desktop, or another " +
    "process holds the display in exclusive full-screen mode."
  : "On macOS this is almost always a missing Screen Recording permission: System Settings → " +
    "Privacy & Security → Screen & System Audio Recording → allow the terminal (or VS Code) " +
    "that runs this tool, then restart it. `--capture playwright` records without it.";

async function listScreenDevices() {
  let stderr = "";
  // The list now and then comes back without its screens, so ask more than once.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    stderr = await new Promise((resolvePromise) => {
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
    const found = [...stderr.matchAll(/\[(\d+)\]\s+Capture screen (\d+)/gi)];
    if (found.length)
      return found.map((m) => ({ device: m[1], index: Number(m[2]) }));
    await sleep(500);
  }
  throw new Error(
    `ffmpeg lists no "Capture screen" device.\n${stderr.slice(-1500)}\n\n${SCREEN_HINT}`,
  );
}

const DISPLAYS_SCRIPT = `
  ObjC.import("AppKit");
  ObjC.import("CoreGraphics");
  const screens = $.NSScreen.screens;
  const out = [];
  for (let i = 0; i < screens.count; i += 1) {
    const screen = screens.objectAtIndex(i);
    const id = ObjC.unwrap(screen.deviceDescription.objectForKey("NSScreenNumber"));
    const bounds = $.CGDisplayBounds(id);
    out.push({
      name: ObjC.unwrap(screen.localizedName),
      x: bounds.origin.x,
      y: bounds.origin.y,
      w: bounds.size.width,
      h: bounds.size.height,
      backingScale: screen.backingScaleFactor,
    });
  }
  JSON.stringify(out);
`;

async function listDisplays() {
  const { stdout } = await run("osascript", [
    "-l",
    "JavaScript",
    "-e",
    DISPLAYS_SCRIPT,
  ]);
  return JSON.parse(stdout);
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const evenOffset = (n) => Math.max(0, Math.round(n / 2) * 2);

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

const cropFilter = (rect) =>
  IS_WINDOWS || !rect ? [] : ["-vf", `crop=${rect.w}:${rect.h}:${rect.x}:${rect.y}`];

async function grabFrame(device, file, rect) {
  await run("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    ...screenInputArgs({ device, fps: 30, cursor: false, clicks: false, rect }),
    ...cropFilter(rect),
    "-frames:v",
    "1",
    file,
  ]).catch((error) => {
    throw new Error(
      `ffmpeg could not grab a frame of the screen.\n${error.message.slice(-1500)}\n\n${SCREEN_HINT}`,
    );
  });
}

async function frameSize(device) {
  const file = join(tmpdir(), `demo-screen-${process.pid}-${device}.png`);
  await grabFrame(device, file);
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0",
    file,
  ]);
  rmSync(file, { force: true });
  const [w, h] = stdout.trim().split(",").map(Number);
  return { w, h };
}

const permutations = (items) =>
  items.length < 2
    ? [items]
    : items.flatMap((item, i) =>
        permutations(items.filter((_, j) => j !== i)).map((rest) => [
          item,
          ...rest,
        ]),
      );

// ffmpeg numbers its screens without naming them, so the shape and size of a frame tell them
// apart, and their order when that is a tie.
function pairDevicesWithDisplays(devices, displays) {
  const mismatch = (device, display, sameIndex) => {
    const shape = device.px.w / device.px.h / (display.w / display.h);
    const size = device.px.w / display.w / display.backingScale;
    return (
      Math.abs(shape - 1) * 10 + Math.abs(size - 1) + (sameIndex ? 0 : 0.05)
    );
  };
  const orders =
    devices.length <= 6
      ? permutations(displays.map((_, i) => i))
      : [displays.map((_, i) => i)];
  let best = null;
  for (const order of orders) {
    const cost = devices.reduce(
      (sum, device, i) =>
        sum +
        (displays[order[i]]
          ? mismatch(device, displays[order[i]], order[i] === i)
          : 0),
      0,
    );
    if (!best || cost < best.cost) best = { cost, order };
  }
  return devices.flatMap((device, i) => {
    const display = displays[best.order[i]];
    return display
      ? [{ ...device, ...display, scale: device.px.w / display.w }]
      : [];
  });
}

async function findMacScreens() {
  const [devices, displays] = await Promise.all([
    listScreenDevices(),
    listDisplays(),
  ]);
  for (const device of devices) device.px = await frameSize(device.device);
  return pairDevicesWithDisplays(devices, displays);
}

async function findWindowsDesktop(page) {
  const px = await frameSize("desktop");
  const size = await page.evaluate(() => ({
    w: window.screen.width,
    h: window.screen.height,
  }));
  return [
    {
      device: "desktop",
      index: 0,
      name: "desktop",
      x: 0,
      y: 0,
      ...size,
      px,
      scale: px.w / size.w,
    },
  ];
}

let screensPromise = null;

const viewportOnDesktop = (page) =>
  page.evaluate(() => ({
    x: window.screenX,
    y: window.screenY + (window.outerHeight - window.innerHeight),
    w: window.innerWidth,
    h: window.innerHeight,
  }));

const overlap = (a, b) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const describeScreen = (s) =>
  `${s.index} "${s.name}" ${s.w}x${s.h} pt at ${s.x},${s.y}`;

async function moveWindowOnto(page, screen, config) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { windowId, bounds } = await cdp.send("Browser.getWindowForTarget");
    const setBounds = (next) =>
      cdp.send("Browser.setWindowBounds", { windowId, bounds: next });
    if (bounds.windowState !== "normal")
      await setBounds({ windowState: "normal" });
    const { x, y } = config.browser.windowPosition;
    await setBounds({ left: screen.x + x, top: screen.y + y });
    if (bounds.windowState === "maximized")
      await setBounds({ windowState: "maximized" });
    await sleep(400);
  } finally {
    await cdp.detach().catch(() => {});
  }
}

async function screenToCapture(config, page) {
  screensPromise ??= IS_WINDOWS ? findWindowsDesktop(page) : findMacScreens();
  const screens = await screensPromise;
  const wanted = config.capture.display ?? "auto";
  const view = await viewportOnDesktop(page);
  if (wanted === "auto" || IS_WINDOWS)
    return screens.reduce((best, s) =>
      overlap(s, view) > overlap(best, view) ? s : best,
    );

  const screen = screens.find((s) => s.index === Number(wanted));
  if (!screen)
    throw new Error(
      `capture.display is ${JSON.stringify(wanted)}, but the screens are: ` +
        `${screens.map(describeScreen).join("; ")}. Use one of those numbers, or "auto".`,
    );
  if (overlap(screen, view) < view.w * view.h)
    await moveWindowOnto(page, screen, config);
  return screen;
}

function cropWithin(screen, view) {
  const { scale, px } = screen;
  const left = (view.x - screen.x) * scale;
  const top = (view.y - screen.y) * scale;
  const rect = {
    x: evenOffset(left),
    y: evenOffset(top),
    w: even(view.w * scale),
    h: even(view.h * scale),
  };
  const fits = {
    w: even(Math.min(rect.w, px.w - rect.x)),
    h: even(Math.min(rect.h, px.h - rect.y)),
  };
  // A window that starts off the screen would shift every coordinate in the timeline.
  if (left < -2 || top < -2 || fits.w < rect.w / 2 || fits.h < rect.h / 2)
    throw new Error(
      `The page (${view.w}x${view.h} at ${view.x},${view.y}) is not on the captured screen ` +
        `${describeScreen(screen)}. Move the browser window fully onto it, set ` +
        '`capture.display` to the screen it is on, or leave it on "auto".',
    );
  if (fits.w < rect.w || fits.h < rect.h)
    console.warn(
      `   ⚠️ the page hangs off screen ${screen.index}: capturing ${fits.w}x${fits.h} of ${rect.w}x${rect.h} px.`,
    );
  return { ...rect, ...fits };
}

async function viewportCrop(config, page) {
  const screen = await screenToCapture(config, page);
  const view = await viewportOnDesktop(page);
  return { screen, css: view, ...cropWithin(screen, view) };
}

/** Moves the real pointer off the page, where it would keep a hover tooltip up for the whole take. */
export async function parkRealPointer(page) {
  const config = page.__director?.config;
  const screen =
    config?.capture.mode === "screen"
      ? await screenToCapture(config, page)
      : await page.evaluate(() => ({
          x: 0,
          y: 0,
          w: window.screen.width,
          h: window.screen.height,
        }));
  const x = screen.x + screen.w - 2;
  const y = screen.y + screen.h - 2;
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

const SYNC_COLOUR_MIN = 170;

async function meanChroma(file, withinMs) {
  const { stdout } = await run("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    ...(withinMs ? ["-t", String(withinMs / 1000)] : []),
    "-i",
    file,
    "-vf",
    "scale=32:32,signalstats,metadata=print:file=-",
    "-f",
    "null",
    "-",
  ]);
  const frames = [];
  for (const line of stdout.split("\n")) {
    const time = line.match(/pts_time:([\d.]+)/);
    if (time) frames.push({ ms: parseFloat(time[1]) * 1000 });
    const stat = line.match(/signalstats\.([UV])AVG=([\d.]+)/);
    if (stat && frames.length) frames.at(-1)[stat[1]] = parseFloat(stat[2]);
  }
  return frames;
}

const showsSyncColour = (f) => f.U > SYNC_COLOUR_MIN && f.V > SYNC_COLOUR_MIN;

let browserSeenOn = null;
let announcedScreen = null;

async function assertBrowserIsCaptured(page, rect) {
  if (browserSeenOn === rect.screen.index) return;
  const file = join(tmpdir(), `demo-screen-check-${process.pid}.png`);
  await page.evaluate(() => window.__demo?.syncMark(true));
  try {
    await sleep(150);
    await grabFrame(rect.screen.device, file, rect);
    const [frame] = await meanChroma(file);
    if (!frame || !showsSyncColour(frame))
      throw new Error(
        `The browser window does not show in the capture of screen ${describeScreen(rect.screen)}. ` +
          "Either another window covers it, or the capture shows only the desktop.\n\n" +
          SCREEN_HINT,
      );
    browserSeenOn = rect.screen.index;
  } finally {
    rmSync(file, { force: true });
    await page.evaluate(() => window.__demo?.syncMark(false)).catch(() => {});
  }
}

const SYNC_SEARCH_MS = 6000;

async function findSyncMark(file, withinMs) {
  const frames = await meanChroma(file, withinMs);
  const on = frames.findIndex(showsSyncColour);
  if (on < 0) return null;
  const off = frames.findIndex((f, i) => i > on && !showsSyncColour(f));
  if (off < 0) return null;
  return { onMs: frames[on].ms, offMs: frames[off].ms };
}

async function probeWidth(file) {
  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width",
    "-of",
    "csv=p=0",
    file,
  ]);
  return Number(stdout.trim());
}

/** Starts capturing the page. `t0` is the wall-clock time of the first frame of the finished file. */
export async function startCapture(config, page, outFile) {
  mkdirSync(config.paths.segments, { recursive: true });
  return config.capture.mode === "playwright"
    ? startScreencast(config, page, outFile)
    : startScreenRecording(config, page, outFile);
}

async function startScreenRecording(config, page, outFile) {
  const rect = await viewportCrop(config, page);
  const { screen } = rect;
  if (announcedScreen !== screen.index) {
    announcedScreen = screen.index;
    console.log(
      `   screen ${describeScreen(screen)} → ${screen.px.w}x${screen.px.h} px (scale ${screen.scale.toFixed(3)})`,
    );
  }
  await assertBrowserIsCaptured(page, rect);
  const { fps, crf, preset, captureCursor, captureClicks } = config.capture;
  const rawFile = outFile.replace(/\.mp4$/, ".raw.mkv");

  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    ...screenInputArgs({
      device: screen.device,
      fps,
      cursor: captureCursor,
      clicks: captureClicks,
      rect,
    }),
    ...cropFilter(rect),
    "-r",
    String(fps),
    "-c:v",
    "libx264",
    // Encoded again when the head is cut, so this pass only has to keep up and lose nothing.
    "-preset",
    "ultrafast",
    "-crf",
    "12",
    "-pix_fmt",
    "yuv420p",
    rawFile,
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
    throw new Error(
      `ffmpeg screen capture failed to start.\n${stderr.slice(-1500)}\n\n${SCREEN_HINT}`,
    );
  }

  // ffmpeg delivers its first frame some unknown time after it starts, so the page flashes a
  // colour that is found in the file afterwards and cut off together with everything before it.
  const shownAt = await page.evaluate(() => window.__demo?.syncMark(true));
  await sleep(300);
  const clearedAt = await page.evaluate(() => window.__demo?.syncMark(false));
  const t0 = clearedAt ?? Date.now();

  return {
    t0,
    async stop() {
      await sleep(config.capture.tailMs);
      const stoppedAt = Date.now();
      child.stdin.write("q");
      child.stdin.end();
      const code = await Promise.race([
        exited,
        sleep(8000).then(() => "timeout"),
      ]);
      if (code === "timeout") child.kill("SIGINT");
      await Promise.race([exited, sleep(4000)]);
      const said = stderr.replace(/^objc\[.*\n?/gm, "").trim();
      if (said) console.warn(`   ffmpeg: ${said.slice(-500)}`);

      if (!existsSync(rawFile) || statSync(rawFile).size < 1024) {
        throw new Error(
          `screen capture produced no usable file (${rawFile}).\n${stderr.slice(-1500)}`,
        );
      }
      const duration = await probeDuration(rawFile).catch(() => 0);
      if (duration < 500) {
        throw new Error(
          `screen capture produced only ${duration}ms of video (${rawFile}).\n${stderr.slice(-1500)}`,
        );
      }

      const mark = await findSyncMark(
        rawFile,
        config.capture.leadInMs + SYNC_SEARCH_MS,
      ).catch(() => null);
      // Without the mark, assume the last frame was captured when ffmpeg was told to stop.
      const headMs = mark
        ? mark.offMs
        : Math.max(0, duration - (stoppedAt - t0));
      const sync = mark
        ? {
            method: "marker",
            headMs: Math.round(headMs),
            errorMs: Math.round(
              Math.abs(mark.offMs - mark.onMs - (clearedAt - shownAt)),
            ),
          }
        : { method: "duration", headMs: Math.round(headMs) };
      if (!mark)
        console.warn(
          "   ⚠️ the sync flash was not found in the capture (a black recording means Screen " +
            "Recording permission is missing) — timing is estimated from the file's length.",
        );

      await run("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-ss",
        (Math.max(0, headMs - 2) / 1000).toFixed(3),
        "-i",
        rawFile,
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
      ]);
      rmSync(rawFile, { force: true });
      return { file: outFile, captureScale: rect.w / rect.css.w, sync };
    },
  };
}

async function startScreencast(config, page, outFile) {
  const { fps, crf, preset } = config.capture;
  const child = spawn(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-c:v",
      "mjpeg",
      "-framerate",
      String(fps),
      "-i",
      "-",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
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
    ],
    { stdio: ["pipe", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  child.stdin.on("error", () => {});
  const exited = new Promise((resolvePromise) => {
    child.on("close", resolvePromise);
    child.on("error", (e) => {
      stderr += `\n${e.message}`;
      resolvePromise(-1);
    });
  });

  const cdp = await page.context().newCDPSession(page);
  let t0 = null;
  let latest = null;
  let written = 0;
  let firstFrame;
  const gotFirst = new Promise((resolvePromise) => (firstFrame = resolvePromise));

  // The browser sends a frame only when the picture changes, so the last one is repeated to
  // keep a constant frame rate.
  const repeatLatestUntil = (ms) => {
    if (t0 === null || !latest) return;
    const due = Math.ceil(((ms - t0) * fps) / 1000);
    for (; written < due; written += 1) child.stdin.write(latest);
  };

  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const now = Date.now();
    const stamped = (metadata?.timestamp ?? 0) * 1000;
    // The stamp is wall-clock time on current browsers; fall back to arrival if it is not.
    const at = Math.abs(stamped - now) < 2000 ? stamped : now;
    repeatLatestUntil(at);
    latest = Buffer.from(data, "base64");
    firstFrame();
  });
  const scale = screencastScale(config);
  const size = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: config.capture.jpegQuality ?? 92,
    everyNthFrame: 1,
    maxWidth: Math.round(size.width * scale),
    maxHeight: Math.round(size.height * scale),
  });
  await Promise.race([gotFirst, sleep(2000)]);
  t0 = Date.now();

  return {
    t0,
    async stop() {
      await sleep(config.capture.tailMs);
      await cdp.send("Page.stopScreencast").catch(() => {});
      repeatLatestUntil(Date.now());
      await cdp.detach().catch(() => {});
      child.stdin.end();
      // Dense frames encode slower than they arrive, so a long scene needs time to catch up.
      const patienceMs = 60000 + (written / fps) * 3000;
      const code = await Promise.race([exited, sleep(patienceMs)]);
      if (code !== 0 || !existsSync(outFile) || statSync(outFile).size < 1024)
        throw new Error(
          `screencast capture produced no usable file (${outFile}).\n${stderr.slice(-1500)}`,
        );
      const width = await probeWidth(outFile);
      const css = await page.evaluate(() => window.innerWidth);
      return {
        file: outFile,
        captureScale: Number((width / css).toFixed(4)),
        sync: { method: "screencast", headMs: 0, frames: written },
      };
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
