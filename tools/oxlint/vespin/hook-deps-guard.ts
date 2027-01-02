import { writeFileSync } from "node:fs";
import path from "node:path";

import type { Baseline } from "./shared/baseline.ts";
import { gitFiles, UNTRACKED_TOO } from "./shared/git-files.ts";
import {
  findHookDepSuppressions,
  groupViolationsByRule,
  HOOK_DEP_RULE_IDS,
  HOOK_DEP_RULES,
  HOOK_DEPS_SOURCE,
  type HookDepRule,
  type HookDepViolation,
  hookDepProblems,
  readHookDepBaselines,
  runHookDepsOxlint,
  shrunkHookDepBaselines,
} from "./shared/hook-deps-guard.ts";
import { PLUGIN_DIRECTORY, REPOSITORY_ROOT, UI_SURFACE_ROOTS } from "./shared/repository-path.ts";

const SHRINK_FLAG = "--shrink";

function watchedSourceFiles(): readonly string[] {
  return gitFiles(REPOSITORY_ROOT, [...UNTRACKED_TOO, "--", ...UI_SURFACE_ROOTS]).filter((file) =>
    HOOK_DEPS_SOURCE.test(file),
  );
}

function writeBaseline(rule: HookDepRule, baseline: Baseline): void {
  const file = path.join(PLUGIN_DIRECTORY, HOOK_DEP_RULES[rule].baselineFile);
  writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`);
}

function main(): void {
  const suppressions = findHookDepSuppressions(REPOSITORY_ROOT, watchedSourceFiles());
  if (suppressions.length > 0) {
    process.stderr.write(
      `error: hook-deps-guard takes no suppression; fix the hook dependency or state update instead:\n${suppressions.map((place) => `  ${place}`).join("\n")}\n`,
    );
    process.exitCode = 1;
    return;
  }

  const violations = runHookDepsOxlint();
  const byRule = groupViolationsByRule(violations);
  let baselines = readHookDepBaselines();

  if (process.argv.includes(SHRINK_FLAG)) {
    baselines = shrunkHookDepBaselines(byRule, baselines);
    for (const rule of HOOK_DEP_RULE_IDS) {
      writeBaseline(rule, baselines[rule]);
    }
  }

  const problemsByRule = hookDepProblems(byRule, baselines);
  for (const rule of HOOK_DEP_RULE_IDS) {
    const problems = problemsByRule.get(rule) ?? [];
    if (problems.length === 0) continue;
    const byFile = byRule.get(rule) ?? new Map<string, readonly HookDepViolation[]>();
    const spec = HOOK_DEP_RULES[rule];
    const places = problems.flatMap(({ file, says, grew }) => [
      `  ${file}: ${says}`,
      ...(grew ? (byFile.get(file) ?? []) : []).map(
        (violation) => `    ${violation.file}:${violation.line}: ${violation.message}`,
      ),
    ]);
    process.stderr.write(
      `error: ${rule} refuses ${spec.refuses}. To fix: ${spec.remedy} (or run \`node tools/oxlint/vespin/hook-deps-guard.ts --shrink\` after lowering a baselined file).\n${places.join("\n")}\n`,
    );
    process.exitCode = 1;
  }
}

main();
