import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { accountEndLoadedRule } from "./account-end-loaded.ts";

const code = "onAccountEnd(() => held.clear());";

const inApp = (file: string) => path.join(REPOSITORY_ROOT, "apps/mobile/src", file);

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester().run("account-end-loaded", accountEndLoadedRule, {
  valid: [
    { code, filename: inApp("split-picks.ts") },
    { code, filename: inApp("account-session.test.ts") },
  ],
  invalid: [{ code, filename: inApp("a-new-store.ts"), errors: [{ messageId: "notLoaded" }] }],
});
