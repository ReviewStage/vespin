import { expect, it } from "vitest";
import { INLINE_CODE_TARGET, inlineCodeTarget } from "./inline-code-target.js";

it("reads a path in a Mac agent's worktree of its repository as a file, in the folder either layout keeps it in", () => {
  const agent = "/Users/dev/.vespin/agents/6f1c2a4e-0b7d-4c55-9a3e-2d8f61b0c9a1";
  const file = { kind: INLINE_CODE_TARGET.FILE, path: "packages/a.ts", line: 12 };

  expect(inlineCodeTarget(`${agent}/repository/packages/a.ts:12`, "Acme/web")).toEqual(file);
  expect(inlineCodeTarget(`${agent}/acme/web/packages/a.ts:12`, "Acme/web")).toEqual(file);
  expect(inlineCodeTarget(`${agent}/acme/other/packages/a.ts:12`, "Acme/web")).toBeUndefined();
});

it("reads a path under either cloud checkout root as a file, and no other path under /data", () => {
  const file = { kind: INLINE_CODE_TARGET.FILE, path: "packages/a.ts", line: 12 };

  expect(inlineCodeTarget("/workspace/repository/packages/a.ts:12", "Acme/web")).toEqual(file);
  expect(inlineCodeTarget("/data/workspace/repository/packages/a.ts:12", "Acme/web")).toEqual(file);
  expect(inlineCodeTarget("/workspace/acme/web/packages/a.ts:12", "Acme/web")).toEqual(file);
  expect(inlineCodeTarget("/data/workspace/acme/web/packages/a.ts:12", "Acme/web")).toEqual(file);
  expect(inlineCodeTarget("/workspace/acme/web/packages/a.ts:12", null)).toBeUndefined();
  expect(inlineCodeTarget("/workspace/acme/other/packages/a.ts:12", "Acme/web")).toBeUndefined();
  expect(inlineCodeTarget("/data/workspace/other/packages/a.ts:12", "Acme/web")).toBeUndefined();
  expect(inlineCodeTarget("/data/packages/a.ts:12", "Acme/web")).toBeUndefined();
});
