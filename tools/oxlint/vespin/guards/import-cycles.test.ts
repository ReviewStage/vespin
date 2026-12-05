import { describe, expect, it } from "vitest";

import { cycleProblems } from "./import-cycles.ts";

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
});
