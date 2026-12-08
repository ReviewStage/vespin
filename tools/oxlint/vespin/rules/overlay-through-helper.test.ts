import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { overlayThroughHelperRule } from "./overlay-through-helper.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);

const PANEL_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example.tsx");
const OVERLAY_FILE = path.join(REPOSITORY_ROOT, "packages/sync/src/overlay.ts");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("overlay-through-helper", overlayThroughHelperRule, {
  valid: [
    { code: "pending.delete(id);\ndb.update(table);", filename: PANEL_FILE },
    { code: "client.setQueryData(key, rows);", filename: OVERLAY_FILE },
  ],
  invalid: [
    {
      code: 'import { useOptimistic as layDraft } from "react";\nconst [shown, lay] = layDraft(rows);\nconst [other] = useOptimistic(rows);\nqueryClient.setQueriesData(filter, rows);\nthis.tasksCollection.insert(row);',
      filename: PANEL_FILE,
      errors: [
        { messageId: "overlay", data: { primitive: "useOptimistic" } },
        { messageId: "overlay", data: { primitive: "useOptimistic" } },
        { messageId: "overlay", data: { primitive: "setQueriesData" } },
        { messageId: "overlay", data: { primitive: "tasksCollection.insert" } },
      ],
    },
  ],
});
