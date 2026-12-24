import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { grownEdges, layerProblems } from "./package-layers.ts";

const BASELINE = "tools/oxlint/vespin/package-layers-baseline.json";

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function problemsOf(
  files: Readonly<Record<string, string>>,
  layers: Readonly<Record<string, readonly string[]>>,
  baseline: Readonly<Record<string, readonly string[]>>,
): readonly string[] {
  const root = mkdtempSync(path.join(tmpdir(), "package-layers-"));
  made.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return layerProblems(root, Object.keys(files), layers, baseline);
}

const uiManifest = JSON.stringify({
  name: "@repo/ui",
  dependencies: { "@repo/features": "workspace:*", effect: "catalog:" },
});

describe("layerProblems", () => {
  it("passes a baselined edge while a file imports it", () => {
    const files = {
      "packages/ui/package.json": uiManifest,
      "packages/ui/src/a.ts": 'import { a } from "@repo/features/a";\n',
    };
    expect(problemsOf(files, { "packages/ui": [] }, { "packages/ui": ["@repo/features"] })).toEqual(
      [],
    );
  });

  it("names a baselined edge once its last import is gone", () => {
    const files = {
      "packages/ui/package.json": JSON.stringify({ name: "@repo/ui" }),
      "packages/ui/src/a.ts": `// import { a } from "@repo/features/a";\nexport const a = 'import "@repo/features/a"';\n`,
    };
    expect(problemsOf(files, { "packages/ui": [] }, { "packages/ui": ["@repo/features"] })).toEqual(
      [`${BASELINE} names packages/ui → @repo/features, which no file imports: delete it`],
    );
  });

  it("names a baselined edge its row allows", () => {
    const files = {
      "packages/ui/package.json": uiManifest,
      "packages/ui/src/a.ts": 'import { a } from "@repo/features/a";\n',
    };
    const rows = { "packages/ui": ["@repo/features"] };
    expect(problemsOf(files, rows, rows)).toEqual([
      `${BASELINE} names packages/ui → @repo/features, which is allowed: delete it`,
    ]);
  });

  it("names a dependency the row refuses, and a package with no row", () => {
    const files = {
      "packages/ui/package.json": uiManifest,
      "packages/new/package.json": JSON.stringify({ name: "@repo/new" }),
    };
    expect(problemsOf(files, { "packages/ui": [] }, {})).toEqual([
      "packages/new has no row in layers.json: add one",
      "packages/ui/package.json depends on @repo/features, which its row in layers.json refuses",
    ]);
  });
});

describe("grownEdges", () => {
  it("refuses a new edge of a package that stood before, and takes a new package's", () => {
    const current = {
      "packages/ui": ["@repo/features", "@repo/settings"],
      "packages/device": ["@repo/host"],
    };
    const before = { "packages/ui": ["@repo/features"] };
    expect(grownEdges(current, before, (directory) => directory === "packages/ui")).toEqual([
      `${BASELINE} adds packages/ui → @repo/settings, which its base did not hold`,
    ]);
  });
});
