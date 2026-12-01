import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { subscriptionSaysStartRule } from "./subscription-says-start.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const SOURCE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/use-known-names.ts");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("subscription-says-start", subscriptionSaysStartRule, {
  valid: [
    { code: "tasks.subscribeChanges(heard, { includeInitialState: false });", filename: SOURCE },
    { code: "tasks.subscribeChanges(heard, { includeInitialState: true });", filename: SOURCE },
    // A value handed in is the caller's to say.
    { code: "tasks.subscribeChanges(heard, options);", filename: SOURCE },
  ],
  invalid: [
    {
      code: "tasks.subscribeChanges(heard);",
      filename: SOURCE,
      errors: [{ messageId: "start" }],
    },
    {
      code: "tasks.subscribeChanges(heard, { where: (row) => row.done });",
      filename: SOURCE,
      errors: [{ messageId: "start" }],
    },
  ],
});
