import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import {
  type Baseline,
  type BaselineProblem,
  baselineProblems,
  readBaseline,
  shrunkBaseline,
} from "./baseline.ts";
import { suppressionLines } from "./press-guard.ts";
import { PLUGIN_DIRECTORY, REPOSITORY_ROOT } from "./repository-path.ts";

export const HOOK_DEPS_SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;

export const HOOK_DEPS_DIRS = [
  "packages/panel",
  "packages/ui",
  "apps/mobile",
  "packages/ui-native",
] as const;

export const HOOK_DEP_RULE = {
  EXHAUSTIVE_DEPS: "react-hooks/exhaustive-deps",
  SET_STATE_IN_EFFECT: "react/set-state-in-effect",
} as const;

export type HookDepRule = (typeof HOOK_DEP_RULE)[keyof typeof HOOK_DEP_RULE];

export const HOOK_DEP_RULE_IDS: readonly HookDepRule[] = [
  HOOK_DEP_RULE.EXHAUSTIVE_DEPS,
  HOOK_DEP_RULE.SET_STATE_IN_EFFECT,
];

interface HookDepRuleSpec {
  readonly code: string;
  readonly baselineFile: string;
  readonly aliases: readonly string[];
  readonly refuses: string;
  readonly remedy: string;
}

export const HOOK_DEP_RULES: Readonly<Record<HookDepRule, HookDepRuleSpec>> = {
  [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: {
    code: "react-hooks(exhaustive-deps)",
    baselineFile: "exhaustive-deps-baseline.json",
    aliases: ["react-hooks/exhaustive-deps", "react/exhaustive-deps"],
    refuses: "missing or stale React hook dependencies",
    remedy:
      "include every reactive value read by the hook in its dependency array, or restructure the effect so it does not close over stale state",
  },
  [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: {
    code: "react(set-state-in-effect)",
    baselineFile: "set-state-in-effect-baseline.json",
    aliases: ["react/set-state-in-effect", "react-hooks/set-state-in-effect"],
    refuses: "synchronous setState calls directly inside useEffect",
    remedy:
      "derive the value during render, reset state via a React key, or update state in the event handler or async callback that triggers the change",
  },
};

const CODE_TO_RULE: ReadonlyMap<string, HookDepRule> = new Map(
  HOOK_DEP_RULE_IDS.map((rule) => [HOOK_DEP_RULES[rule].code, rule]),
);

const HOOK_DEP_SUPPRESSION_NAMES: readonly string[] = HOOK_DEP_RULE_IDS.flatMap(
  (rule) => HOOK_DEP_RULES[rule].aliases,
);

const OXLINT_CONFIG = path.join(PLUGIN_DIRECTORY, "hook-deps.oxlintrc.json");
const OXLINT_BIN = path.join(REPOSITORY_ROOT, "node_modules", ".bin", "oxlint");
const OXLINT_OUTPUT_BYTES = 64 * 1024 * 1024;
const OXLINT_CLEAN = 0;
const OXLINT_FOUND_ISSUES = 1;

const OxlintSpanSchema = Schema.Struct({
  line: Schema.optional(Schema.Number),
  column: Schema.optional(Schema.Number),
});

const OxlintLabelSchema = Schema.Struct({
  span: Schema.optional(OxlintSpanSchema),
});

const OxlintDiagnosticSchema = Schema.Struct({
  code: Schema.String,
  filename: Schema.String,
  message: Schema.String,
  help: Schema.optional(Schema.String),
  labels: Schema.optional(Schema.Array(OxlintLabelSchema)),
});

const OxlintOutputSchema = Schema.Struct({
  diagnostics: Schema.Array(OxlintDiagnosticSchema),
});

export interface HookDepViolation {
  readonly rule: HookDepRule;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

function parseOxlintDiagnostics(stdout: string): readonly HookDepViolation[] {
  const parsed = Schema.decodeUnknownSync(Schema.fromJsonString(OxlintOutputSchema))(stdout);
  return parsed.diagnostics.map((diagnostic) => {
    const rule = CODE_TO_RULE.get(diagnostic.code);
    if (rule === undefined) {
      throw new Error(`unexpected oxlint diagnostic code: ${diagnostic.code}`);
    }
    const file = diagnostic.filename.split(path.sep).join("/").replace(/^\.\//u, "");
    const line = diagnostic.labels?.[0]?.span?.line ?? 1;
    return { rule, file, line, message: diagnostic.message };
  });
}

export function runHookDepsOxlint(
  root: string = REPOSITORY_ROOT,
  targets: readonly string[] = HOOK_DEPS_DIRS,
): readonly HookDepViolation[] {
  const result = spawnSync(
    OXLINT_BIN,
    ["--config", OXLINT_CONFIG, "--disable-nested-config", "--format", "json", ...targets],
    {
      cwd: root,
      encoding: "utf8",
      maxBuffer: OXLINT_OUTPUT_BYTES,
    },
  );
  if (result.status !== OXLINT_CLEAN && result.status !== OXLINT_FOUND_ISSUES) {
    throw new Error(
      `oxlint hook-deps check failed (exit ${result.status ?? result.signal}):\n${result.stderr}`,
    );
  }
  return parseOxlintDiagnostics(result.stdout);
}

export function groupViolationsByRule(
  violations: readonly HookDepViolation[],
): ReadonlyMap<HookDepRule, ReadonlyMap<string, readonly HookDepViolation[]>> {
  const grouped = new Map<HookDepRule, Map<string, HookDepViolation[]>>(
    HOOK_DEP_RULE_IDS.map((rule) => [rule, new Map()]),
  );
  for (const violation of violations) {
    const byFile = grouped.get(violation.rule);
    if (byFile === undefined) continue;
    const list = byFile.get(violation.file);
    if (list === undefined) {
      byFile.set(violation.file, [violation]);
    } else {
      list.push(violation);
    }
  }
  return grouped;
}

function countsByFile(
  byFile: ReadonlyMap<string, readonly HookDepViolation[]>,
): ReadonlyMap<string, number> {
  return new Map([...byFile].map(([file, list]) => [file, list.length]));
}

export function readHookDepBaselines(): Readonly<Record<HookDepRule, Baseline>> {
  return {
    [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: readBaseline(
      HOOK_DEP_RULES[HOOK_DEP_RULE.EXHAUSTIVE_DEPS].baselineFile,
    ),
    [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: readBaseline(
      HOOK_DEP_RULES[HOOK_DEP_RULE.SET_STATE_IN_EFFECT].baselineFile,
    ),
  };
}

export function hookDepProblems(
  byRule: ReadonlyMap<HookDepRule, ReadonlyMap<string, readonly HookDepViolation[]>>,
  baselines: Readonly<Record<HookDepRule, Baseline>>,
): ReadonlyMap<HookDepRule, readonly BaselineProblem[]> {
  return new Map(
    HOOK_DEP_RULE_IDS.map((rule) => {
      const counts = countsByFile(byRule.get(rule) ?? new Map());
      return [rule, baselineProblems(counts, baselines[rule], true)] as const;
    }),
  );
}

export function shrunkHookDepBaselines(
  byRule: ReadonlyMap<HookDepRule, ReadonlyMap<string, readonly HookDepViolation[]>>,
  baselines: Readonly<Record<HookDepRule, Baseline>>,
): Readonly<Record<HookDepRule, Baseline>> {
  return {
    [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: shrunkBaseline(
      countsByFile(byRule.get(HOOK_DEP_RULE.EXHAUSTIVE_DEPS) ?? new Map()),
      baselines[HOOK_DEP_RULE.EXHAUSTIVE_DEPS],
    ),
    [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: shrunkBaseline(
      countsByFile(byRule.get(HOOK_DEP_RULE.SET_STATE_IN_EFFECT) ?? new Map()),
      baselines[HOOK_DEP_RULE.SET_STATE_IN_EFFECT],
    ),
  };
}

export function findHookDepSuppressions(root: string, files: readonly string[]): readonly string[] {
  const suppressions: string[] = [];
  for (const file of files) {
    if (!HOOK_DEPS_SOURCE.test(file)) continue;
    const absolute = path.join(root, file);
    if (!existsSync(absolute)) continue;
    const text = readFileSync(absolute, "utf8");
    for (const name of HOOK_DEP_SUPPRESSION_NAMES) {
      for (const line of suppressionLines(text, (rule) => rule === name)) {
        suppressions.push(`${file}:${line}: a disable directive silences ${name}`);
      }
    }
  }
  return suppressions;
}

export function grownBaselineEntries(
  current: Baseline,
  before: Baseline,
  rule: HookDepRule,
): readonly string[] {
  return Object.entries(current).flatMap(([file, count]) => {
    const held = before[file] ?? 0;
    return count > held
      ? [
          `${file} is allowed ${count} ${rule} violation(s) where the base allowed ${held}; ${HOOK_DEP_RULES[rule].remedy}`,
        ]
      : [];
  });
}
