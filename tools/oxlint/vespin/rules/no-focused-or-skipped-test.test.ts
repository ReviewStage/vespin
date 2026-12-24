import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noFocusedOrSkippedTestRule } from "./no-focused-or-skipped-test.ts";

const SPEC_FILE = path.join(REPOSITORY_ROOT, "apps/web/e2e/example.spec.ts");
const TEST_FILE = path.join(REPOSITORY_ROOT, "apps/web/src/example.test.ts");
const SOURCE_FILE = path.join(REPOSITORY_ROOT, "apps/web/src/example.ts");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function weakened(member: string) {
  return [{ messageId: "weakened", data: { member } }];
}

tester.run("no-focused-or-skipped-test", noFocusedOrSkippedTestRule, {
  valid: [
    {
      code: 'test("opens", async () => {});\ntest.describe("inbox", () => {});',
      filename: SPEC_FILE,
    },
    { code: 'test("opens", () => {});', filename: TEST_FILE },
    { code: 'test.skip("opens", () => {});', filename: SOURCE_FILE },
  ],
  invalid: [
    { code: 'test.only("opens", () => {});', filename: SPEC_FILE, errors: weakened("only") },
    { code: 'test.skip("opens", () => {});', filename: SPEC_FILE, errors: weakened("skip") },
    { code: 'test.fixme("opens", () => {});', filename: SPEC_FILE, errors: weakened("fixme") },
    {
      code: 'test.describe.only("inbox", () => {});',
      filename: SPEC_FILE,
      errors: weakened("only"),
    },
    { code: 'it.skip("opens", () => {});', filename: TEST_FILE, errors: weakened("skip") },
  ],
});
