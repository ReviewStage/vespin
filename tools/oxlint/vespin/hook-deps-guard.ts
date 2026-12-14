import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Baseline } from "./shared/baseline.ts";
import {
  groupViolationsByRule,
  HOOK_DEP_RULE_IDS,
  HOOK_DEP_RULES,
  HOOK_DEP_SUPPRESSION_NAMES,
  HOOK_DEPS_DIRS,
  type HookDepRule,
  type HookDepViolation,
  hookDepProblems,
  readHookDepBaselines,
  runHookDepsOxlint,
  shrunkHookDepBaselines,
} from "./shared/hook-deps-guard.ts";
import { guardSuppressionLines } from "./shared/press-guard.ts";
import { PLUGIN_DIRECTORY, REPOSITORY_ROOT, TYPESCRIPT_SOURCE } from "./shared/repository-path.ts";

const SHRINK_FLAG = "--shrink";

function watchedSourceFiles(): readonly string[] {
  const listed = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...HOOK_DEPS_DIRS],
    { cwd: REPOSITORY_ROOT, encoding: "utf8" },
  );
  if (listed.status !== 0) throw new Error(`git ls-files failed:\n${listed.stderr}`);
  return listed.stdout.split("\0").filter((file) => TYPESCRIPT_SOURCE.test(file));
}

function writeBaseline(rule: HookDepRule, baseline: Baseline): void {
  const file = path.join(PLUGIN_DIRECTORY, HOOK_DEP_RULES[rule].baselineFile);
  writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`);
}

const suppressions: string[] = [];
for (const file of watchedSourceFiles()) {
  const absolute = path.join(REPOSITORY_ROOT, file);
  if (!existsSync(absolute)) continue;
  const text = readFileSync(absolute, "utf8");
  for (const name of HOOK_DEP_SUPPRESSION_NAMES) {
    for (const line of guardSuppressionLines(text, name)) {
      suppressions.push(`${file}:${line}: a disable directive silences ${name}`);
    }
  }
}

if (suppressions.length > 0) {
  process.stderr.write(
    `error: hook-deps-guard takes no suppression; fix the hook dependency or state update instead:\n${suppressions.map((place) => `  ${place}`).join("\n")}\n`,
  );
  process.exitCode = 1;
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
