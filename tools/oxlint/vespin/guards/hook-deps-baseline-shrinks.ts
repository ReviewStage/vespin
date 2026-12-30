import {
  HOOK_DEP_RULE_IDS,
  HOOK_DEP_RULES,
  readHookDepBaselines,
} from "../shared/hook-deps-guard.ts";
import { grownSinceBase } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

async function grownProblems(root: string): Promise<readonly string[]> {
  const current = readHookDepBaselines();
  return HOOK_DEP_RULE_IDS.flatMap((rule) =>
    grownSinceBase(root, current[rule], {
      variable: "HOOK_DEPS_BASELINE_BASE",
      name: HOOK_DEP_RULES[rule].baselineFile,
      counted: `${rule} violation(s)`,
      remedy: HOOK_DEP_RULES[rule].remedy,
    }),
  );
}

export const hookDepsBaselineShrinksGuard: RepositoryGuard = {
  holds:
    "exhaustive-deps-baseline.json and set-state-in-effect-baseline.json only shrink against the commit they build on",
  problems: grownProblems,
};
