import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { noArrayIsArrayRule } from "./no-array-is-array.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);

const TS_FILE = path.join(REPOSITORY_ROOT, "packages/features/src/example.ts");
const MJS_FILE = path.join(REPOSITORY_ROOT, "scripts/example.mjs");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("no-array-is-array", noArrayIsArrayRule, {
  valid: [
    {
      code: 'import { isWireArray } from "@repo/wire";\nconst ok = isWireArray(value);',
      filename: TS_FILE,
    },
    {
      code: 'import { Array as Arr } from "effect";\nconst ok = Arr.isArray(value);',
      filename: TS_FILE,
    },
    {
      code: 'import { Array } from "effect";\nconst ok = Array.isArray(value);',
      filename: TS_FILE,
    },
    {
      code: 'import * as Array from "effect/Array";\nconst ok = Array.isArray(value);',
      filename: TS_FILE,
    },
    {
      code: 'const ok = Array.isArray(value);\nimport { Array } from "effect";',
      filename: TS_FILE,
    },
    {
      code: 'import { Array } from "effect";\nconst { isArray } = Array;\nconst ok = isArray(value);',
      filename: TS_FILE,
    },
    {
      code: "function check(Array: { isArray(value: unknown): boolean }) { return Array.isArray(1); }",
      filename: TS_FILE,
    },
    {
      code: "function check(window: { Array: { isArray(value: unknown): boolean } }) { return window.Array.isArray(1); }",
      filename: TS_FILE,
    },
    {
      code: "const ok = Array.isArray(value);",
      filename: MJS_FILE,
    },
  ],
  invalid: [
    {
      code: "const ok = Array.isArray(value);",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: "const lists = items.filter(Array.isArray);",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: 'const ok = Array["isArray"](value);',
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: "const ok = globalThis.Array.isArray(value);",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: 'import { Array } from "effect";\nconst ok = globalThis.Array.isArray(value);',
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: "const ok = window.Array.isArray(value);",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: "const { isArray } = Array;",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: "const { isArray: check } = globalThis.Array;",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
    {
      code: "let isArray;\n({ isArray } = Array);",
      filename: TS_FILE,
      errors: [{ messageId: "arrayIsArray" }],
    },
  ],
});
