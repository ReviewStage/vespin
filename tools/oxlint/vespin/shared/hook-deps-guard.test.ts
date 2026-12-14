import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  groupViolationsByRule,
  grownBaselineEntries,
  HOOK_DEP_RULE,
  hookDepProblems,
  runHookDepsOxlint,
  shrunkHookDepBaselines,
} from "./hook-deps-guard.ts";

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function workspaceOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), "hook-deps-guard-"));
  made.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

const MISSING_DEP_AND_SET_STATE = [
  'import { useEffect, useState } from "react";',
  "export function Example({ value }: { readonly value: string }) {",
  "  const [count, setCount] = useState(0);",
  "  useEffect(() => {",
  "    setCount(value.length);",
  "  }, []);",
  "  return count;",
  "}",
  "",
].join("\n");

const CLEAN_COMPONENT = [
  'import { useEffect } from "react";',
  "export function Example({ value }: { readonly value: string }) {",
  "  useEffect(() => {",
  "    void value.length;",
  "  }, [value]);",
  "  return null;",
  "}",
  "",
].join("\n");

describe("hookDepsGuard", () => {
  it("fails on unbaselined missing hook dependencies and setState-in-effect, and passes when baselined", () => {
    const file = "packages/panel/src/example.tsx";
    const root = workspaceOf({ [file]: MISSING_DEP_AND_SET_STATE });
    const byRule = groupViolationsByRule(runHookDepsOxlint(root, ["packages/panel"]));

    const unbaselined = hookDepProblems(byRule, {
      [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: {},
      [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: {},
    });
    expect(unbaselined.get(HOOK_DEP_RULE.EXHAUSTIVE_DEPS)).toEqual([
      { file, says: "holds 1 where 0 may stand", grew: true },
    ]);
    expect(unbaselined.get(HOOK_DEP_RULE.SET_STATE_IN_EFFECT)).toEqual([
      { file, says: "holds 1 where 0 may stand", grew: true },
    ]);

    const baselined = hookDepProblems(byRule, {
      [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: { [file]: 1 },
      [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: { [file]: 1 },
    });
    expect(baselined.get(HOOK_DEP_RULE.EXHAUSTIVE_DEPS)).toEqual([]);
    expect(baselined.get(HOOK_DEP_RULE.SET_STATE_IN_EFFECT)).toEqual([]);
  });

  it("flags stale baseline entries and shrinks them when violations are fixed", () => {
    const file = "packages/panel/src/example.tsx";
    const root = workspaceOf({ [file]: CLEAN_COMPONENT });
    const byRule = groupViolationsByRule(runHookDepsOxlint(root, ["packages/panel"]));
    const baselines = {
      [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: { [file]: 1 },
      [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: { [file]: 1 },
    };

    const problems = hookDepProblems(byRule, baselines);
    expect(problems.get(HOOK_DEP_RULE.EXHAUSTIVE_DEPS)).toEqual([
      { file, says: "holds 0 where its baseline allows 1; lower it to 0", grew: false },
    ]);
    expect(problems.get(HOOK_DEP_RULE.SET_STATE_IN_EFFECT)).toEqual([
      { file, says: "holds 0 where its baseline allows 1; lower it to 0", grew: false },
    ]);

    const shrunk = shrunkHookDepBaselines(byRule, baselines);
    expect(shrunk).toEqual({
      [HOOK_DEP_RULE.EXHAUSTIVE_DEPS]: {},
      [HOOK_DEP_RULE.SET_STATE_IN_EFFECT]: {},
    });
  });

  it("refuses any baseline growth against the base commit", () => {
    const before = { "packages/panel/src/a.tsx": 2 };
    expect(
      grownBaselineEntries(
        { "packages/panel/src/a.tsx": 1 },
        before,
        HOOK_DEP_RULE.EXHAUSTIVE_DEPS,
      ),
    ).toEqual([]);
    expect(
      grownBaselineEntries(
        { "packages/panel/src/a.tsx": 3, "packages/panel/src/b.tsx": 1 },
        before,
        HOOK_DEP_RULE.EXHAUSTIVE_DEPS,
      ),
    ).toHaveLength(2);
  });
});
