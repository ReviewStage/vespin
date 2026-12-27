import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noReachHelperInLiveRule } from "./no-reach-helper-in-live.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const STORE = "@repo/database/models/workspace-store";

const at = (file: string, code: string) => ({ code, filename: path.join(REPOSITORY_ROOT, file) });

const live = (code: string) => at("packages/service/src/live/reads/example.ts", code);

const refused = (code: string, name: string) => ({
  ...live(code),
  errors: [{ messageId: "reachHelper", data: { name } }],
});

tester.run("no-reach-helper-in-live", noReachHelperInLiveRule, {
  valid: [
    live(`import { taskReadableBy } from "${STORE}";`),
    live('import { taskScope } from "@repo/database/core/scope";'),
    at("packages/service/src/inbox/example.ts", `import { itemVisibleTo } from "${STORE}";`),
    at("packages/service/src/live/example.test.ts", `import { taskReachableBy } from "${STORE}";`),
  ],
  invalid: [
    ...["workspaceReachableBy", "taskReachableBy", "agentReachableBy", "itemVisibleTo"].map(
      (name) => refused(`import { ${name} } from "${STORE}";`, name),
    ),
    {
      ...at(
        "packages/service/src/live/live-scope.ts",
        `import { taskReachableBy as reach } from "${STORE}";`,
      ),
      errors: [{ messageId: "reachHelper", data: { name: "taskReachableBy" } }],
    },
    refused(`export { itemVisibleTo } from "${STORE}";`, "itemVisibleTo"),
    refused(`import * as store from "${STORE}";`, STORE),
    refused(`export * from "${STORE}";`, STORE),
  ],
});
