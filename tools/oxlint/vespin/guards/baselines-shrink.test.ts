import { readdirSync } from "node:fs";

import { afterEach, expect, it } from "vitest";

import { HOOK_DEP_RULES } from "../shared/hook-deps-guard.ts";
import { HOST_DATA_BASELINE } from "../shared/host-data-guard.ts";
import { LAYERS_BASELINE_FILE } from "../shared/package-layers-guard.ts";
import {
  PLUGIN_DIRECTORY,
  readPluginFile,
  UI_SURFACE_ROOTS,
  UI_SURFACES_FILE,
} from "../shared/repository-path.ts";
import { STYLE_RULE_IDS, STYLE_RULES } from "../shared/style-guard.ts";
import { grownSinceBase, readCounts } from "./base-file.ts";
import { baselinesShrinkGuard, RATCHETED } from "./baselines-shrink.ts";
import { baseRepository, clearBaseRepositories } from "./testing/base-repository.ts";

const VARIABLE = "LINT_BASELINES_BASE";

const SURFACES = { [UI_SURFACES_FILE]: readPluginFile(UI_SURFACES_FILE) };

const CLEAN: Readonly<Record<string, string>> = {
  "arrow-keys.json": '{ "exempt": [], "baseline": {} }',
};

const ONE_ROW = { variable: VARIABLE, name: "rows.json", counted: "row(s)", remedy: "fix it" };

afterEach(clearBaseRepositories);

it("ratchets every baseline the plugin holds", () => {
  const ratcheted = new Set<string>([
    ...RATCHETED.map(({ name }) => name),
    ...Object.values(HOST_DATA_BASELINE),
    ...Object.values(HOOK_DEP_RULES).map(({ baselineFile }) => baselineFile),
    "overlay-baseline.json",
    LAYERS_BASELINE_FILE,
    ...STYLE_RULE_IDS.filter((rule) => !STYLE_RULES[rule].backlog).map(
      (rule) => `style-baselines/${rule}.json`,
    ),
  ]);
  const held = readdirSync(PLUGIN_DIRECTORY, { recursive: true, encoding: "utf8" }).filter(
    (file) =>
      !file.startsWith("node_modules/") &&
      file.endsWith(".json") &&
      (/baseline/u.test(file) || /"baseline":/u.test(readPluginFile(file))),
  );
  expect(held.filter((file) => !ratcheted.has(file))).toEqual([]);
});

it("passes baselines that hold what the base held", async () => {
  const root = baseRepository(VARIABLE, {
    ...SURFACES,
    ...Object.fromEntries(RATCHETED.map(({ name }) => [name, readPluginFile(name)])),
  });
  expect(await baselinesShrinkGuard.problems(root)).toEqual([]);
});

it("refuses every row the base did not hold, in each baseline", async () => {
  const root = baseRepository(VARIABLE, {
    ...SURFACES,
    ...Object.fromEntries(
      RATCHETED.map(({ name }) => [
        name,
        CLEAN[name] ?? (name.startsWith("retired/") ? '{ "instead": "x" }' : "{}"),
      ]),
    ),
  });
  const rows = RATCHETED.flatMap(({ name, rowsIn = readCounts }) =>
    Object.keys(rowsIn(readPluginFile(name))),
  );
  expect(await baselinesShrinkGuard.problems(root)).toHaveLength(rows.length);
});

it("refuses a raised count on every surface the base guarded", () => {
  const root = baseRepository(VARIABLE, { ...SURFACES, "rows.json": "{}" });
  const rows = Object.fromEntries(UI_SURFACE_ROOTS.map((surface) => [`${surface}a.ts`, 1]));
  expect(grownSinceBase(root, rows, ONE_ROW)).toHaveLength(UI_SURFACE_ROOTS.length);
});

it("refuses a raised count on a row the base held, with no surface list in the base", () => {
  const root = baseRepository(VARIABLE, { "rows.json": '{ "packages/panel/a.ts": 1 }' });
  const rows = { "packages/panel/a.ts": 2, "packages/panel/b.ts": 1 };
  expect(grownSinceBase(root, rows, ONE_ROW)).toEqual([
    expect.stringContaining("packages/panel/a.ts"),
  ]);
});

it("takes the rows a surface new to the guard brings, and no others", () => {
  const root = baseRepository(VARIABLE, {
    [UI_SURFACES_FILE]: '["packages/panel/"]',
    "rows.json": "{}",
  });
  const rows = { "packages/panel/a.ts": 1, "packages/host/a.ts": 1, "apps/mobile/a.ts": 1 };
  expect(grownSinceBase(root, rows, ONE_ROW)).toEqual([
    expect.stringContaining("packages/panel/a.ts"),
    expect.stringContaining("packages/host/a.ts"),
  ]);
});
