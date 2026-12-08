import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { appStateThroughSliceRule } from "./app-state-through-slice.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);

const PANEL_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example.tsx");
const MOBILE_FILE = path.join(REPOSITORY_ROOT, "apps/mobile/src/tasks/example.tsx");

const PANEL =
  'import { useQuery } from "@tanstack/react-query";\nimport { appStateQuery, selectRun, useAppStateSlice } from "../use-app-state.js";\n';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("app-state-through-slice", appStateThroughSliceRule, {
  valid: [
    { code: `${PANEL}const run = useAppStateSlice(selectRun);`, filename: PANEL_FILE },
    {
      code: 'import { useQuery } from "@tanstack/react-query";\nimport { appStateQuery } from "../host/app-state-query";\nconst run = useQuery({ ...appStateQuery, select: selectRun }).data;',
      filename: MOBILE_FILE,
    },
  ],
  invalid: [
    {
      code: `${PANEL}const run = useQuery({ ...appStateQuery, select: selectRun }).data;\nconst { data } = useQuery({ ...appStateQuery, select });`,
      filename: PANEL_FILE,
      errors: [{ messageId: "selected" }, { messageId: "selected" }],
    },
  ],
});
