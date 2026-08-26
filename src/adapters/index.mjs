import generic from "./generic.mjs";
import afas from "./afas.mjs";

const ADAPTERS = { generic, afas };

/**
 * An adapter is everything the director cannot know about a particular app: how to tell it has
 * finished booting, how to move between screens without a full page load, and which escape hatches
 * a scene may reach for. Demos that drive a plain website need none of it, hence the default.
 */
export function getAdapter(config) {
  const name = config?.app?.adapter ?? "generic";
  const adapter = ADAPTERS[name];
  if (!adapter)
    throw new Error(
      `Unknown app adapter "${name}". Available: ${Object.keys(ADAPTERS).join(", ")}.`,
    );
  return adapter;
}

/** The adapter a page was launched with, so helpers keep working without threading config through. */
export function adapterFor(page, config) {
  return page?.__director?.adapter ?? getAdapter(config);
}

export function configFor(page, config) {
  return config ?? page?.__director?.config ?? {};
}
