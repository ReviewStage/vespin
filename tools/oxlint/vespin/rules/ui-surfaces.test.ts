import path from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vitest";

import { HOST_READ_BASELINE } from "../shared/host-read-guard.ts";
import { REPOSITORY_ROOT, UI_SURFACE_ROOTS } from "../shared/repository-path.ts";
import { noAwaitBeforeNavRule } from "./no-await-before-nav.ts";
import { noFollowOutsideHostReadRule } from "./no-follow-outside-host-read.ts";
import { noQueryStatusGateRule } from "./no-query-status-gate.ts";
import { noUiOverlayOrDraftRule } from "./no-ui-overlay-or-draft.ts";
import { noUnseededDetailReadRule } from "./no-unseeded-detail-read.ts";
import { uiDataThroughHostRule } from "./ui-data-through-host.ts";
import { writeThroughMutationRule } from "./write-through-mutation.ts";

const at = (file: string) => path.join(REPOSITORY_ROOT, file);

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });

const FOLLOW = "acts[ACT_KIND.TASKS_REPOSITORIES_FOLLOW]({ workspaceId });";

const HOT_PATH_RULES: Readonly<
  Record<string, { readonly rule: Rule; readonly code: string; readonly messageId: string }>
> = {
  "no-await-before-nav": {
    rule: noAwaitBeforeNavRule,
    code: "const row = { onPress: async () => { await refresh(); openTask(id); } };",
    messageId: "waits",
  },
  "no-follow-outside-host-read": {
    rule: noFollowOutsideHostReadRule,
    code: FOLLOW,
    messageId: "newRead",
  },
  "no-query-status-gate": {
    rule: noQueryStatusGateRule,
    code: 'import { inboxItemsQuery } from "@repo/host/react";\nconst { isPending } = useQuery(inboxItemsQuery(id));',
    messageId: "gate",
  },
  "no-ui-overlay-or-draft": {
    rule: noUiOverlayOrDraftRule,
    code: "localStorage.setItem(key, text);",
    messageId: "draft",
  },
  "no-unseeded-detail-read": {
    rule: noUnseededDetailReadRule,
    code: "function useExample(id) {\n  const read = useQuery({ queryKey: [id], queryFn });\n  if (read.isPending) return WAITING;\n  return read.data;\n}",
    messageId: "unseeded",
  },
  "ui-data-through-host": {
    rule: uiDataThroughHostRule,
    code: "useQuery({ queryKey: ['a'], queryFn: read });",
    messageId: "rawRead",
  },
  "write-through-mutation": {
    rule: writeThroughMutationRule,
    code: "tellAct(ACT_KIND.TASKS_RENAME, { id });",
    messageId: "bareWrite",
  },
};

for (const [name, { rule, code, messageId }] of Object.entries(HOT_PATH_RULES)) {
  tester.run(`${name} on every UI surface`, rule, {
    valid: [{ code, filename: at("packages/service/src/use-example.ts") }],
    invalid: UI_SURFACE_ROOTS.flatMap((root) =>
      ["use-example.ts", "use-example.tsx"].map((file) => ({
        code,
        filename: at(`${root}${file}`),
        errors: [{ messageId }],
      })),
    ),
  });
}

const [BASELINED = "", HELD = 0] = Object.entries(HOST_READ_BASELINE)[0] ?? [];

it("holds a baselined file to compare against", () => {
  expect(HELD).toBeGreaterThan(0);
});

tester.run("no-follow-outside-host-read from its baseline", noFollowOutsideHostReadRule, {
  valid: [{ code: FOLLOW.repeat(HELD), filename: at(BASELINED) }],
  invalid: [
    {
      code: FOLLOW.repeat(HELD + 1),
      filename: at(BASELINED),
      errors: [{ messageId: "newRead" }],
    },
    { code: "", filename: at(BASELINED), errors: [{ messageId: "staleBaseline" }] },
  ],
});
