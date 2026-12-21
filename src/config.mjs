import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Resolve a path from config relative to the project root. */
export function rootPath(...parts) {
  const p = join(...parts);
  return isAbsolute(p) ? p : join(ROOT, p);
}

/**
 * Minimal .env reader. Keeps API keys out of config.json and out of the shell history.
 * Values already present in process.env win, so `ELEVENLABS_API_KEY=... pnpm record` still works.
 */
export function loadEnv() {
  const file = rootPath(".env");
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function deepMerge(base, override) {
  if (
    Array.isArray(override) ||
    override === null ||
    typeof override !== "object"
  )
    return override;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    out[key] =
      key in base && typeof base[key] === "object" && !Array.isArray(base[key])
        ? deepMerge(base[key], value)
        : value;
  }
  return out;
}

/** Every folder under demos/ that carries a demo.yaml. */
export function listDemos() {
  const dir = rootPath("demos");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && existsSync(join(dir, entry.name, "demo.yaml")),
    )
    .map((entry) => entry.name)
    .sort();
}

/**
 * Which demo the command applies to: an explicit --demo wins, then a `demo` key in
 * config.local.json, then the only demo there is. With several to choose from we refuse to guess,
 * because picking the wrong one silently overwrites someone else's takes.
 */
function resolveDemo(explicit, local) {
  const available = listDemos();
  const wanted = explicit ?? local.demo;
  if (wanted) {
    if (!available.includes(wanted))
      throw new Error(
        `Unknown demo "${wanted}". Available: ${available.join(", ") || "none yet"}.`,
      );
    return wanted;
  }
  if (available.length === 1) return available[0];
  if (!available.length)
    throw new Error(
      "No demos found under demos/. Create one with `pnpm run demo:new <id>`.",
    );
  throw new Error(
    `Several demos exist (${available.join(", ")}). Pick one with --demo <id>.`,
  );
}

const readYaml = (file) => YAML.parse(readFileSync(file, "utf8")) ?? {};
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/**
 * Tokens a demo may use in target paths and goto actions, as in `/{environment}/home`. Adapters
 * define what is worth parameterising; `environment` is here because a hosted app often keeps it in the path.
 */
export function fillVars(config, path) {
  const vars = {
    environment: config.target.environment ?? "",
    ...(config.target.vars ?? {}),
  };
  return Object.entries(vars).reduce(
    (out, [key, value]) => out.replaceAll(`{${key}}`, value),
    path ?? "",
  );
}

/**
 * Config is layered, later wins: tool defaults, then what the demo needs, then what this machine
 * needs, then what the command line asked for. Machine beats demo so a local server or microphone
 * always applies; the command line beats everything so a flag is never silently ignored.
 *
 * Machine settings come in two flavours. Whatever sits at the top level of config.local.json
 * applies to every demo — your microphone, say. Whatever sits under `demos.<id>` applies to that
 * demo alone, which is what you want for a host, because two demos rarely share a server.
 */
export function loadConfig({ demo, overrides = {} } = {}) {
  loadEnv();
  const localFile = rootPath("config.local.json");
  const { demos: localPerDemo = {}, ...local } = existsSync(localFile)
    ? readJson(localFile)
    : {};
  const id = resolveDemo(demo, local);
  const demoDir = rootPath("demos", id);

  let merged = readJson(rootPath("config.json"));
  merged = deepMerge(merged, readYaml(join(demoDir, "demo.yaml")));
  merged = deepMerge(merged, local);
  merged = deepMerge(merged, localPerDemo[id] ?? {});
  merged = deepMerge(merged, overrides);

  merged.demo = { id, dir: demoDir };

  const fill = (path) => fillVars(merged, path);
  merged.target.startPath = fill(merged.target.startPath);
  merged.target.startUrl = new URL(
    merged.target.startPath,
    merged.target.baseUrl,
  ).toString();
  merged.target.viewPath = fill(merged.target.viewPath);
  merged.target.viewUrl = merged.target.viewPath
    ? new URL(merged.target.viewPath, merged.target.baseUrl).toString()
    : merged.target.startUrl;

  // Sessions are per demo because two demos may sign in to different apps, or as different users.
  const stateFile = merged.browser.storageState
    ? rootPath(merged.browser.storageState)
    : rootPath("state", `${id}.json`);
  const outDir = join(demoDir, merged.output.dir);
  merged.output.finalName = merged.output.finalName ?? `${id}.mp4`;
  merged.paths = {
    root: ROOT,
    demo: demoDir,
    out: outDir,
    audio: join(outDir, "audio"),
    segments: join(outDir, "segments"),
    scenes: demoDir,
    voice: join(demoDir, "voice"),
    state: dirname(stateFile),
    stateFile,
  };
  return merged;
}
