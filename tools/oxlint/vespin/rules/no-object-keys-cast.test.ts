import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { noObjectKeysCastRule } from "./no-object-keys-cast.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const SOURCE = path.join(REPOSITORY_ROOT, "packages/host/src/app-state.ts");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("no-object-keys-cast", noObjectKeysCastRule, {
  valid: [
    { code: "const slices = Record.keys(SLICES);", filename: SOURCE },
    // Counting the keys reads them as strings, which is all `Object.keys` answers.
    { code: "const same = Object.keys(a).length === Object.keys(b).length;", filename: SOURCE },
  ],
  invalid: [
    {
      code: "const slices = Object.keys(SLICES) as Slice[];",
      filename: SOURCE,
      errors: [{ messageId: "cast" }],
    },
    {
      code: "const names = (Object.keys(labels) as Value[]).map((value) => value);",
      filename: path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/use-tasks-tab.tsx"),
      errors: [{ messageId: "cast" }],
    },
  ],
});
