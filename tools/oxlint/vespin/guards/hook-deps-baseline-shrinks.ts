import { grownBaselineEntries } from "../shared/baseline.ts";
import {
  HOOK_DEP_RULE_IDS,
  HOOK_DEP_RULES,
  readHookDepBaselines,
} from "../shared/hook-deps-guard.ts";
import { baselineAt } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

async function grownProblems(root: string): Promise<readonly string[]> {
  const current = readHookDepBaselines();
  return HOOK_DEP_RULE_IDS.flatMap((rule) => {
    const before = baselineAt(
      "HOOK_DEPS_BASELINE_BASE",
      root,
      `tools/oxlint/vespin/${HOOK_DEP_RULES[rule].baselineFile}`,
    );
    if (before === undefined) return [];
    return grownBaselineEntries(
      current[rule],
      before,
      `${rule} violation(s)`,
      HOOK_DEP_RULES[rule].remedy,
    );
  });
}

export const hookDepsBaselineShrinksGuard: RepositoryGuard = {
  holds:
    "exhaustive-deps-baseline.json and set-state-in-effect-baseline.json only shrink against the commit they build on",
  problems: grownProblems,
};
