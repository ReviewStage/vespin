import { afterEach, expect, it } from "vitest";

import { HOST_DATA_BASELINE, readHostDataBaseline } from "../shared/host-data-guard.ts";
import { readPluginFile, UI_SURFACES_FILE } from "../shared/repository-path.ts";
import { hostDataBaselinesShrinkGuard } from "./host-data-baselines-shrink.ts";
import { baseRepository, clearBaseRepositories } from "./testing/base-repository.ts";

const NAMES = Object.values(HOST_DATA_BASELINE);

function baseHolding(textOf: (name: (typeof NAMES)[number]) => string): string {
  return baseRepository(
    "HOST_DATA_BASELINE_BASE",
    Object.fromEntries([
      ...NAMES.map((name) => [name, textOf(name)]),
      [UI_SURFACES_FILE, readPluginFile(UI_SURFACES_FILE)],
    ]),
  );
}

afterEach(clearBaseRepositories);

it("passes baselines that hold what the base held", async () => {
  const root = baseHolding((name) => JSON.stringify(readHostDataBaseline(name)));
  expect(await hostDataBaselinesShrinkGuard.problems(root)).toEqual([]);
});

it("refuses every row the base did not hold, in each baseline", async () => {
  const root = baseHolding(() => "{}");
  const rows = NAMES.flatMap((name) => Object.keys(readHostDataBaseline(name)));
  expect(await hostDataBaselinesShrinkGuard.problems(root)).toHaveLength(rows.length);
});
