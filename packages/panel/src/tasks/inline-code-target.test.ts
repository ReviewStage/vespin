import { expect, it } from "vitest";
import { INLINE_CODE_TARGET, inlineCodeTarget } from "./inline-code-target.js";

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
