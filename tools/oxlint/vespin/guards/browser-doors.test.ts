import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, expect, it } from "vitest";

import { browserDoorProblems } from "./browser-doors.ts";

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function repositoryOf(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), "browser-doors-"));
  made.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

it("names a bare Node import behind a followed package's door", () => {
  const root = repositoryOf({
    "packages/host/src/index.ts": 'export * from "./rows.js";\n',
    "packages/host/src/rows.ts":
      'import { pool } from "@repo/sync/pool";\nexport const rows = pool;\n',
    "packages/sync/package.json": JSON.stringify({
      name: "@repo/sync",
      exports: { "./pool": "./src/pool.js" },
    }),
    "packages/sync/src/pool.ts": 'import "node:fs";\nexport const pool = 1;\n',
  });
  const door = {
    name: "@repo/host",
    root: "packages/host/src",
    entries: ["index.ts"],
    forbidden: /^node:/u,
    follows: ["packages/sync"],
  };
  expect(browserDoorProblems(root, door)).toEqual([
    "@repo/host: packages/sync/src/pool.ts imports node:fs",
  ]);
});
