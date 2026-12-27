import { describe, expect, it } from "vitest";

import { configProblems, ignoredFiles, isPluginRule, suppressionLines } from "./press-guard.ts";

const RULE = "vespin/no-node-test";

describe("suppressionLines", () => {
  it("finds a line, next-line, and block directive naming a plugin rule", () => {
    const text = [
      `<div onClick={go} /> // oxlint-disable-line ${RULE}`,
      `// eslint-disable-next-line ${RULE} -- a reason`,
      `{/* oxlint-disable-next-line react/no-array-index-key, ${RULE} */}`,
      `/* oxlint-disable ${RULE} */`,
    ].join("\n");
    expect(suppressionLines(text, isPluginRule)).toEqual([1, 2, 3, 4]);
  });

  it("finds a directive naming no rule, which silences every rule", () => {
    const text = [
      "// oxlint-disable-next-line",
      "/* eslint-disable */",
      "// oxlint-disable -- why",
    ].join("\n");
    expect(suppressionLines(text, isPluginRule)).toEqual([1, 2, 3]);
  });

  it("finds a plugin rule named on a later line of a block directive", () => {
    const text = `/* oxlint-disable anti-slop/no-runtime-typeof,\n  ${RULE} */`;
    expect(suppressionLines(text, isPluginRule)).toEqual([1]);
  });

  it("passes directives for other rules, and a plugin rule named only in a reason", () => {
    const text = [
      "// oxlint-disable-next-line react/no-array-index-key -- a skeleton's blocks never move.",
      `/* oxlint-disable anti-slop/no-runtime-typeof -- unlike ${RULE} */`,
      `// ${RULE} has no escape hatch`,
      "// oxlint-enable",
    ].join("\n");
    expect(suppressionLines(text, isPluginRule)).toEqual([]);
  });
});

describe("configProblems", () => {
  const NAMES = ["no-node-test", "enforce-delete-with-where"];
  const rules = { [RULE]: "error", "vespin/enforce-delete-with-where": "error" };

  it("holds where every plugin rule is an error and overrides name other rules", () => {
    const overrides = [{ files: ["packages/panel/**"], rules: { other: "off" } }];
    expect(configProblems({ rules, overrides }, NAMES)).toEqual([]);
  });

  it("refuses a plugin rule left out or set below an error", () => {
    const { [RULE]: _, ...without } = rules;
    for (const weak of [without, { ...rules, [RULE]: "warn" }, { ...rules, [RULE]: "off" }]) {
      expect(configProblems({ rules: weak }, NAMES)).toEqual([
        `"rules" must set "${RULE}" to "error"`,
      ]);
    }
  });

  it("refuses an override naming a plugin rule, except a listed one in test files", () => {
    const overriding = (glob: string, rule: string) =>
      configProblems({ rules, overrides: [{ files: [glob], rules: { [rule]: "off" } }] }, NAMES);
    expect(overriding("**/*.test.ts", RULE)).toHaveLength(1);
    expect(overriding("packages/panel/**", "vespin/enforce-delete-with-where")).toHaveLength(1);
    expect(overriding("**/*.test.ts", "vespin/enforce-delete-with-where")).toEqual([]);
  });
});

describe("ignoredFiles", () => {
  const panel = "packages/panel/src/tasks/inbox-pane.tsx";
  const ui = "packages/ui/src/components/button/button.tsx";
  const hook = ".claude/hooks/notify.mjs";

  it("finds a folder, a glob, and a bare name that hide a watched file", () => {
    expect(ignoredFiles({ ignorePatterns: ["packages/panel/**"] }, [panel, ui])).toEqual(
      new Map([["packages/panel/**", [panel]]]),
    );
    expect(ignoredFiles({ ignorePatterns: ["/packages/panel/"] }, [panel])).toEqual(
      new Map([["/packages/panel/", [panel]]]),
    );
    expect(ignoredFiles({ ignorePatterns: ["*.tsx"] }, [panel, hook])).toEqual(
      new Map([["*.tsx", [panel]]]),
    );
    expect(ignoredFiles({ ignorePatterns: ["tasks"] }, [panel, ui])).toEqual(
      new Map([["tasks", [panel]]]),
    );
  });

  it("finds a wildcard that hides a dotfile or a file in a dot folder", () => {
    const dotfile = "packages/panel/src/.private.tsx";
    const inDotFolder = "packages/panel/.hidden/row.tsx";
    expect(ignoredFiles({ ignorePatterns: ["packages/panel/**"] }, [dotfile, inDotFolder])).toEqual(
      new Map([["packages/panel/**", [dotfile, inDotFolder]]]),
    );
    expect(ignoredFiles({ ignorePatterns: ["*.tsx"] }, [dotfile])).toEqual(
      new Map([["*.tsx", [dotfile]]]),
    );
    expect(ignoredFiles({ ignorePatterns: [".private.tsx"] }, [dotfile, panel])).toEqual(
      new Map([[".private.tsx", [dotfile]]]),
    );
  });

  it("passes patterns that hide no watched file, and a file a later ! brings back", () => {
    expect(
      ignoredFiles({ ignorePatterns: [".claude/**", "tools/oxlint/vespin/**"] }, [panel, ui]),
    ).toEqual(new Map());
    expect(ignoredFiles({ ignorePatterns: ["packages/**", `!${panel}`] }, [panel, ui])).toEqual(
      new Map([["packages/**", [ui]]]),
    );
    expect(ignoredFiles({ rules: {} }, [panel])).toEqual(new Map());
  });
});
