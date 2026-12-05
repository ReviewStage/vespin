import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { cycleProblems, importGraph, packageDoors } from "./import-cycles.ts";

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function repositoryOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), "import-cycles-"));
  made.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

describe("cycleProblems", () => {
  it("fails a new edge that closes a cycle inside a knot the baseline already holds", () => {
    const graph = new Map([
      ["a.tsx", ["b.tsx"]],
      ["b.tsx", ["a.tsx", "c.tsx"]],
      ["c.tsx", ["a.tsx"]],
    ]);
    const baseline = new Map([
      ["a.tsx", new Set(["b.tsx"])],
      ["b.tsx", new Set(["a.tsx"])],
    ]);
    expect(cycleProblems(graph, baseline)).toEqual([
      "b.tsx imports c.tsx, which closes a new import cycle",
      "c.tsx imports a.tsx, which closes a new import cycle",
    ]);
  });

  it("names a baseline row whose cycle no longer stands", () => {
    const graph = new Map([
      ["a.ts", ["b.ts"]],
      ["b.ts", []],
    ]);
    const baseline = new Map([
      ["a.ts", new Set(["b.ts"])],
      ["b.ts", new Set(["a.ts"])],
    ]);
    expect(cycleProblems(graph, baseline)).toEqual([
      "tools/oxlint/vespin/import-cycle-baseline.json names a.ts → b.ts, which no longer closes a cycle: delete it",
      "tools/oxlint/vespin/import-cycle-baseline.json names b.ts → a.ts, which no longer closes a cycle: delete it",
    ]);
  });

  it("follows a package's own exports, an explicit source extension, and an emitted .js name", () => {
    const root = repositoryOf({
      "packages/kit/package.json": JSON.stringify({
        name: "@repo/kit",
        exports: { "./b": "./src/b.js" },
      }),
      "packages/kit/src/a.ts": 'import { b } from "@repo/kit/b";\nexport const a = b;\n',
      "packages/kit/src/b.ts": 'import { c } from "./c.mts";\nexport const b = c;\n',
      "packages/kit/src/c.mts":
        'import type { T } from "./t.js";\nimport { a } from "./a.js";\nexport const c: T = a;\n',
      "packages/kit/src/t.ts": 'import { c } from "./c.mts";\nexport type T = typeof c;\n',
    });
    const files = [
      "packages/kit/src/a.ts",
      "packages/kit/src/b.ts",
      "packages/kit/src/c.mts",
      "packages/kit/src/t.ts",
    ];
    const doors = packageDoors(root, ["packages/kit/package.json"]);
    expect(cycleProblems(importGraph(root, files, doors), new Map())).toEqual([
      "packages/kit/src/a.ts imports packages/kit/src/b.ts, which closes a new import cycle",
      "packages/kit/src/b.ts imports packages/kit/src/c.mts, which closes a new import cycle",
      "packages/kit/src/c.mts imports packages/kit/src/a.ts, which closes a new import cycle",
    ]);
  });
});
