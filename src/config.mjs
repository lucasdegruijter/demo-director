import { readFileSync, existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

export function loadConfig(overrides = {}) {
  loadEnv();
  const config = deepMerge(
    JSON.parse(readFileSync(rootPath("config.json"), "utf8")),
    overrides,
  );
  const local = rootPath("config.local.json");
  const merged = existsSync(local)
    ? deepMerge(config, JSON.parse(readFileSync(local, "utf8")))
    : config;

  merged.target.startPath = merged.target.startPath.replace(
    "{environment}",
    merged.target.environment,
  );
  merged.target.startUrl = new URL(
    merged.target.startPath,
    merged.target.baseUrl,
  ).toString();
  merged.target.viewPath = (merged.target.viewPath ?? "").replace(
    "{environment}",
    merged.target.environment,
  );
  merged.target.viewUrl = merged.target.viewPath
    ? new URL(merged.target.viewPath, merged.target.baseUrl).toString()
    : merged.target.startUrl;
  merged.paths = {
    out: rootPath(merged.output.dir),
    audio: rootPath(merged.output.dir, "audio"),
    segments: rootPath(merged.output.dir, "segments"),
    state: rootPath("state"),
    scenes: rootPath("scenes"),
  };
  return merged;
}
