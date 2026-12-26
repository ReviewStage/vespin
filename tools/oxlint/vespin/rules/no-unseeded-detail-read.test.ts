import path from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { REPOSITORY_ROOT } from "../shared/repository-path.ts";
import { noUnseededDetailReadRule } from "./no-unseeded-detail-read.ts";

const SCREEN_FILE = path.join(REPOSITORY_ROOT, "apps/mobile/src/screens/example-screens.tsx");
const PAGE_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/desktop/example-page.tsx");
const CARD_FILE = path.join(REPOSITORY_ROOT, "packages/panel/src/tasks/example-card.tsx");

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

function screen(body: string): string {
  return `import { heldTaskQuery } from "../live-reads.js";\nfunction Example({ id }) {\n  ${body}\n  return <Page task={read.data} />;\n}`;
}

const ONE_SHOT = "{ queryKey: [id], queryFn: () => askAct(READ, { id }) }";

const unseeded = [{ messageId: "unseeded" as const }];

tester.run("no-unseeded-detail-read", noUnseededDetailReadRule, {
  valid: [
    {
      name: "asks only for a row that is not held",
      code: screen(
        "const held = useRow(id);\n  const read = useQuery({ ...pageQueryOptions(id), enabled: held === undefined });\n  if (held !== undefined) return <Page task={held} />;\n  if (read.isPending) return <Skeleton />;",
      ),
      filename: PAGE_FILE,
    },
    {
      name: "seeds the read",
      code: screen(
        "const read = useQuery({ queryKey: [id], queryFn, placeholderData: held });\n  if (read.isPending) return <Skeleton />;",
      ),
      filename: SCREEN_FILE,
    },
    {
      name: "reads the app state",
      code: screen(
        "const { data } = useQuery({ ...appStateQuery, select });\n  if (data === undefined) return <Skeleton />;",
      ),
      filename: SCREEN_FILE,
    },
    {
      name: "reads through a live read",
      code: screen(
        "const read = useQuery(heldTaskQuery(id));\n  if (read.data === undefined) return <Skeleton />;",
      ),
      filename: PAGE_FILE,
    },
    {
      name: "waits in one part of a drawn page",
      code: screen(
        `const read = useQuery(${ONE_SHOT});\n  return <Page>{read.isPending ? <Spinner /> : <Runs runs={read.data} />}</Page>;`,
      ),
      filename: PAGE_FILE,
    },
    {
      name: "a press checks the read",
      code: screen(
        `const read = useQuery(${ONE_SHOT});\n  const again = () => { if (read.isFetching) return; void read.refetch(); };`,
      ),
      filename: PAGE_FILE,
    },
    {
      name: "a write is pending",
      code: screen(
        "const write = useMutation(actMutation(SAVE));\n  if (write.isPending) return <Saving />;",
      ),
      filename: PAGE_FILE,
    },
    {
      name: "not a detail screen",
      code: screen(`const read = useQuery(${ONE_SHOT});\n  if (read.isPending) return null;`),
      filename: CARD_FILE,
    },
  ],
  invalid: [
    {
      name: "returns a skeleton while a one-shot read is out",
      code: screen(
        `const read = useQuery(${ONE_SHOT});\n  if (read.isPending) return <Skeleton />;`,
      ),
      filename: PAGE_FILE,
      errors: unseeded,
    },
    {
      name: "enabled says only which subject",
      code: screen(
        "const { data: task, isLoading: reading } = useQuery({ ...pageQueryOptions(id), enabled: id !== undefined });\n  if (reading || failed) { return <Skeleton />; }\n  if (task === undefined) return null;",
      ),
      filename: SCREEN_FILE,
      errors: [...unseeded, ...unseeded],
    },
    {
      name: "through a named test, in the returned choice",
      code: screen(
        'const read = useQuery(pageQueryOptions(id));\n  const reading = read.status === "pending";\n  return reading ? <Skeleton /> : <Page task={read.data} />;',
      ),
      filename: PAGE_FILE,
      errors: unseeded,
    },
  ],
});
