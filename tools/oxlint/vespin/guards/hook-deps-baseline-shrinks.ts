import { execFileSync } from "node:child_process";
import { env } from "node:process";

import { Schema } from "effect";

import { type Baseline, BaselineSchema } from "../shared/baseline.ts";
import {
  grownBaselineEntries,
  HOOK_DEP_RULE_IDS,
  HOOK_DEP_RULES,
  readHookDepBaselines,
} from "../shared/hook-deps-guard.ts";
import type { RepositoryGuard } from "./guard.ts";

function baseBaseline(root: string, baselineFile: string): Baseline | undefined {
  const base = env.HOOK_DEPS_BASELINE_BASE;

  if (base === undefined || base === "") return undefined;

  const git = (args: readonly string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" });

  try {
    git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`]);
  } catch {
    throw new Error(
      `HOOK_DEPS_BASELINE_BASE names ${base}, which is no commit this checkout holds`,
    );
  }

  const object = `${base}:tools/oxlint/vespin/${baselineFile}`;

  try {
    git(["cat-file", "-e", object]);
  } catch {
    return undefined;
  }

  return Schema.decodeUnknownSync(Schema.fromJsonString(BaselineSchema))(git(["show", object]));
}

async function grownProblems(root: string): Promise<readonly string[]> {
  const current = readHookDepBaselines();
  return HOOK_DEP_RULE_IDS.flatMap((rule) => {
    const before = baseBaseline(root, HOOK_DEP_RULES[rule].baselineFile);
    if (before === undefined) return [];
    return grownBaselineEntries(current[rule], before, rule);
  });
}

export const hookDepsBaselineShrinksGuard: RepositoryGuard = {
  holds:
    "exhaustive-deps-baseline.json and set-state-in-effect-baseline.json only shrink against the commit they build on",
  problems: grownProblems,
};
