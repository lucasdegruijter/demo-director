import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import generic from "./generic.mjs";
import afas from "./afas.mjs";

const BUILT_IN = { generic, afas };

/**
 * An adapter is everything the director cannot know about a particular app: how to tell it has
 * finished booting, how to move between screens without a full page load, and which escape hatches
 * a scene may reach for. Demos that drive a plain website need none of it, hence the default.
 *
 * `app.adapter` names a built-in one, or points at a file inside the demo folder. A demo that needs
 * app knowledge nobody else does should not have to join this registry to get it.
 */
async function baseAdapter(config) {
  const name = config?.app?.adapter ?? "generic";
  if (BUILT_IN[name]) return BUILT_IN[name];

  if (name.startsWith(".") || name.endsWith(".mjs")) {
    const file = join(config.demo.dir, name);
    if (!existsSync(file))
      throw new Error(`Adapter "${name}" not found at ${file}.`);
    const module = await import(pathToFileURL(file).href);
    // Spread over `generic`, so a demo's adapter only has to say what differs.
    return { ...generic, ...(module.default ?? module) };
  }

  throw new Error(
    `Unknown app adapter "${name}". Built in: ${Object.keys(BUILT_IN).join(", ")}. ` +
      `Or point at a file in the demo folder, as in "./adapter.mjs".`,
  );
}

async function demoActions(config) {
  const dir = config.demo?.dir;
  if (!dir) return {};
  const files = [];
  if (existsSync(join(dir, "actions.mjs"))) files.push("actions.mjs");
  if (existsSync(join(dir, "actions")))
    for (const name of readdirSync(join(dir, "actions")).sort())
      if (name.endsWith(".mjs")) files.push(`actions/${name}`);

  const verbs = {};
  const owner = {};
  for (const file of files) {
    let module;
    try {
      module = await import(pathToFileURL(join(dir, file)).href);
    } catch (error) {
      throw new Error(
        `demos/${config.demo.id}/${file} failed to load: ${error.message}`,
      );
    }
    for (const [verb, run] of Object.entries(module.default ?? module)) {
      if (owner[verb])
        throw new Error(
          `demos/${config.demo.id}: the verb "${verb}" is defined in both ${owner[verb]} and ${file}. Keep one.`,
        );
      owner[verb] = file;
      verbs[verb] = run;
    }
  }
  return verbs;
}

export async function resolveAdapter(config) {
  const base = await baseAdapter(config);
  const extra = await demoActions(config);
  if (!Object.keys(extra).length) return base;
  return { ...base, actions: { ...base.actions, ...extra } };
}

/** The adapter a page was launched with, so helpers keep working without threading config through. */
export function adapterFor(page) {
  return page?.__director?.adapter ?? generic;
}

export function configFor(page, config) {
  return config ?? page?.__director?.config ?? {};
}
