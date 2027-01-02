import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { uiDataThroughHostRule } from "./ui-data-through-host.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const PANEL = at("packages/panel/src/tasks/example.tsx");
const RAW_READ = "useQuery({ queryKey: ['a'], queryFn: () => askAct(ACT_KIND.AGENTS_PAGE) });";

tester.run("ui-data-through-host", uiDataThroughHostRule, {
  valid: [
    { code: "useQuery({ ...machinesQuery(accountId), enabled: open });", filename: PANEL },
    { code: "useMutation(actMutation(ACT_KIND.TASKS_RENAME));", filename: PANEL },
    { code: 'import { ORPCError } from "@orpc/client";', filename: PANEL },
    { code: 'import type { RPCLink } from "@orpc/client/message-port";', filename: PANEL },
    { code: RAW_READ, filename: at("packages/panel/src/use-app-state.ts") },
    { code: RAW_READ, filename: at("packages/panel/src/tasks/example.test.tsx") },
    { code: RAW_READ, filename: at("apps/desktop/src/main/example.ts") },
    { code: RAW_READ, filename: at("apps/mobile/src/use-skill-offer.ts") },
  ],
  invalid: [
    ...[
      "packages/panel/src/tasks/example.tsx",
      "apps/mobile/src/example.ts",
      "apps/desktop/src/renderer/example.tsx",
      "apps/web/src/example.tsx",
    ].map((file) => ({
      code: RAW_READ,
      filename: at(file),
      errors: [{ messageId: "rawRead" }],
    })),
    {
      code: "const read = queryOptions({ queryKey, queryFn });\nuseMutation({ mutationFn: send });\nclient.fetchQuery({ queryKey, async queryFn() {} });",
      filename: PANEL,
      errors: [{ messageId: "rawRead" }, { messageId: "rawWrite" }, { messageId: "rawRead" }],
    },
    {
      code: 'import { createORPCClient as open } from "@orpc/client";\nimport * as rpc from "@orpc/client/fetch";',
      filename: PANEL,
      errors: [{ messageId: "rawClient" }, { messageId: "rawClient" }],
    },
    {
      code: `${RAW_READ}\n${RAW_READ}`,
      filename: at("apps/mobile/src/use-skill-offer.ts"),
      errors: [{ messageId: "rawRead" }],
    },
    {
      code: "useQuery(machinesQuery(accountId));",
      filename: at("apps/mobile/src/use-skill-offer.ts"),
      errors: [{ messageId: "staleBaseline", data: { found: "0", expected: "1" } }],
    },
  ],
});
