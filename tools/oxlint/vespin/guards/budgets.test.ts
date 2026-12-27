import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { budgetProblems } from "./budgets.ts";

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function repositoryOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), "budgets-"));
  made.push(root);
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(root, file), text);
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["add", "."], { cwd: root });
  return root;
}

function sites(count: number, direction: "fall" | "rise" = "fall") {
  return {
    sites: {
      counts: "old( sites",
      count,
      direction,
      files: ["*.ts"],
      except: ["*.test.ts"],
      pattern: "\\bold\\(",
    },
  } as const;
}

const twoSites = { "a.ts": "old();\nold();\n", "a.test.ts": "old();\n" };

const oneSite = { "a.ts": "old();\n" };

describe("budgetProblems", () => {
  it("passes a count that stands, and one lowered with its code", () => {
    expect(budgetProblems(repositoryOf(twoSites), sites(2), sites(2))).toEqual([]);
    expect(budgetProblems(repositoryOf(oneSite), sites(1), sites(2))).toEqual([]);
  });

  it("fails code that adds a site, with its number raised or not", () => {
    const root = repositoryOf(twoSites);
    expect(budgetProblems(root, sites(1), sites(1))).toEqual([
      "sites (old( sites) is 2, and its budget of 1 may only fall: change the code, not the number",
    ]);
    expect(budgetProblems(root, sites(2), sites(1))).toEqual([
      "tools/oxlint/vespin/budgets.json moves sites from 1 to 2, and it may only fall",
    ]);
  });

  it("fails code that drops a site and leaves its number", () => {
    expect(budgetProblems(repositoryOf(oneSite), sites(2), sites(2))).toEqual([
      "sites (old( sites) is 1, and tools/oxlint/vespin/budgets.json says 2: set it to 1",
    ]);
  });

  it("holds a rising count the other way", () => {
    const root = repositoryOf(oneSite);
    expect(budgetProblems(root, sites(1, "rise"), sites(0, "rise"))).toEqual([]);
    expect(budgetProblems(root, sites(1, "rise"), sites(2, "rise"))).toEqual([
      "tools/oxlint/vespin/budgets.json moves sites from 2 to 1, and it may only rise",
    ]);
  });

  it("counts files where a budget names no pattern", () => {
    const files = { counts: "files", count: 1, direction: "fall", files: ["*.ts"] } as const;
    expect(budgetProblems(repositoryOf(twoSites), { files }, {})).toEqual([
      "files (files) is 2, and its budget of 1 may only fall: change the code, not the number",
    ]);
  });
});
