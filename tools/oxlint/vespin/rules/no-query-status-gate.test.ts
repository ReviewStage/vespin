import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { noQueryStatusGateRule } from "./no-query-status-gate.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);

const PANEL_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example.tsx");
const ADMIN_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/admin/example.tsx");
const APP_FILE = path.join(REPOSITORY_ROOT, "apps/web/src/app/example.tsx");
const EXCEPTED_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/use-feed-threads.ts");

const LIVE =
  'import { useQuery } from "@tanstack/react-query";\nimport { inboxItemsQuery, useHeld } from "../live-reads.js";\n';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("no-query-status-gate", noQueryStatusGateRule, {
  valid: [
    {
      code: `${LIVE}const feed = useHeld(inboxItemsQuery());\nconst reading = feed.standing;`,
      filename: PANEL_FILE,
    },
    {
      code: 'import { useQuery } from "@tanstack/react-query";\nconst search = useQuery(searchQuery(words));\nconst reading = search.isFetching;',
      filename: PANEL_FILE,
    },
    {
      code: `${LIVE}const feed = useQuery(inboxItemsQuery());\nconst reading = feed.isPending;`,
      filename: ADMIN_FILE,
    },
    {
      code: `${LIVE}const feed = useQuery(inboxItemsQuery());\nconst reading = feed.isPending;`,
      filename: EXCEPTED_FILE,
    },
  ],
  invalid: [
    {
      code: `${LIVE}const feed = useQuery(inboxItemsQuery());\nconst reading = feed.isPending;\nconst { isFetching } = feed;\nconst { status } = useQuery({ ...inboxItemsQuery(), enabled: true });`,
      filename: PANEL_FILE,
      errors: [
        { messageId: "gate", data: { field: "isPending" } },
        { messageId: "gate", data: { field: "isFetching" } },
        { messageId: "gate", data: { field: "status" } },
      ],
    },
    {
      code: 'import { useQuery } from "@tanstack/react-query";\nimport { inboxItemsQuery } from "@repo/panel/live-reads";\nconst reading = useQuery(inboxItemsQuery()).isPending;',
      filename: APP_FILE,
      errors: [{ messageId: "gate", data: { field: "isPending" } }],
    },
    {
      code: `${LIVE}const read = inboxItemsQuery();\nconst failed = useQuery(read).isLoading;`,
      filename: PANEL_FILE,
      errors: [{ messageId: "gate", data: { field: "isLoading" } }],
    },
    {
      code: `${LIVE}const feed = useHeld(inboxItemsQuery());`,
      filename: EXCEPTED_FILE,
      errors: [{ messageId: "staleException" }],
    },
  ],
});
