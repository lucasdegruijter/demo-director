import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { run } from "./shell.mjs";

const cacheFile = (config) => join(config.paths.out, "board-items.json");

/** Pulls the Done column of the GitHub project so the script can be checked for coverage. */
export async function syncBoard(config) {
  const { owner, number, doneStatus } = config.board;
  const { stdout } = await run("gh", [
    "project",
    "item-list",
    String(number),
    "--owner",
    owner,
    "--format",
    "json",
    "--limit",
    "500",
  ]);
  const items = JSON.parse(stdout).items ?? [];
  const done = items
    .filter((item) => item.status === doneStatus)
    .map((item) => ({
      number: item.content?.number,
      repo: (item.repository ?? "").split("/").slice(-1)[0],
      title: (item.title || item.content?.title || "").trim(),
      labels: item.labels ?? [],
      url: item.content?.url,
      body: (item.content?.body ?? "").slice(0, 1200),
    }))
    .filter((item) => item.number);

  mkdirSync(config.paths.out, { recursive: true });
  writeFileSync(cacheFile(config), JSON.stringify(done, null, 2));
  return done;
}

export function loadBoard(config) {
  const file = cacheFile(config);
  if (!existsSync(file))
    throw new Error("No board cache yet — run `pnpm run board` first.");
  return JSON.parse(readFileSync(file, "utf8"));
}

export function coverage(config, script) {
  const board = loadBoard(config);
  const covered = new Map();
  for (const scene of script.scenes) {
    for (const item of scene.items) covered.set(String(item), scene);
  }
  const missing = board.filter((item) => !covered.has(String(item.number)));
  const unknown = [...covered.keys()].filter(
    (key) => !board.some((item) => String(item.number) === key),
  );
  return { board, covered, missing, unknown };
}
