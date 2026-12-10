import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/**
 * A dry run exists so somebody, increasingly an agent, can find out whether a script still works
 * before spending ten minutes recording it. Console output is fine for a human watching it happen
 * and useless for anything else, so a dry run also writes out/dryrun.json (dryrun.<name>.json for
 * a named or scene-limited run): every action it attempted, in order, with what became of it.
 *
 * Statuses are deliberately few:
 *   ok        the action did what it said
 *   warn      it failed, or half-worked, but the run carried on — a stale selector looks like this
 *   skipped   it failed and was marked `optional`, which is what optional is for
 *   error     it failed under --strict and stopped the run
 */
export function createReport(config, script, { name } = {}) {
  const actions = [];
  let where = { scene: null, beat: null, phase: null };
  const startedAt = Date.now();

  return {
    /** Everything recorded from here on belongs to this scene, beat and phase. */
    at(next) {
      where = { ...where, ...next };
    },

    add(entry) {
      actions.push({ ...where, ...entry });
    },

    /** Beat-level timing, so an agent can see narration that outruns its actions or vice versa. */
    beat(entry) {
      actions.push({ ...where, type: "beat", status: "ok", ...entry });
    },

    counts() {
      const out = { ok: 0, warn: 0, skipped: 0, error: 0 };
      for (const a of actions) out[a.status] = (out[a.status] ?? 0) + 1;
      return out;
    },

    /** `completed` is false when the run threw, which matters more than any single action. */
    write(completed, message = null) {
      const counts = this.counts();
      const report = {
        demo: config.demo.id,
        title: script.title,
        generatedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
        completed,
        message,
        counts,
        clean: completed && counts.warn === 0 && counts.error === 0,
        actions,
      };
      mkdirSync(config.paths.out, { recursive: true });
      const file = join(config.paths.out, reportFileName(name));
      writeFileSync(file, JSON.stringify(report, null, 2));
      return { file, report };
    },
  };
}

function reportFileName(name) {
  const safe = name ? String(name).replace(/[^\w.+-]+/g, "_") : "";
  return safe ? `dryrun.${safe}.json` : "dryrun.json";
}

/** Every dry-run report in the demo's out folder, whichever run wrote it. */
export function readReports(config) {
  if (!existsSync(config.paths.out)) return [];
  return readdirSync(config.paths.out)
    .filter((f) => /^dryrun(\..+)?\.json$/.test(f))
    .flatMap((f) => {
      try {
        return [JSON.parse(readFileSync(join(config.paths.out, f), "utf8"))];
      } catch {
        return [];
      }
    });
}

/** The one-line verdict, for the end of a dry run. */
export function summarise({ report, file }) {
  const { counts } = report;
  const parts = [`${counts.ok} ok`];
  if (counts.warn) parts.push(`${counts.warn} warn`);
  if (counts.skipped) parts.push(`${counts.skipped} skipped`);
  if (counts.error) parts.push(`${counts.error} error`);
  return `${report.clean ? "✅" : "⚠️ "} ${parts.join(", ")} — ${file}`;
}

/** The failures worth reading, without scrolling back through the whole run. */
export function problems(report) {
  return report.actions.filter(
    (a) => a.status === "warn" || a.status === "error",
  );
}
