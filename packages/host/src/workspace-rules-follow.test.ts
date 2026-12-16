import { it } from "@effect/vitest";
import {
  WORKSPACE_RULE_STATE,
  WORKSPACE_RULE_WRITTEN,
  type WorkspaceRuleWriteAnswer,
} from "@repo/features/workspace-rule-wire";
import type { WorkspaceRuleLiveRow } from "@repo/features/workspace-rules-live";
import { declaredWrite, entityPool } from "@repo/sync";
import { Effect } from "effect";
import { expect } from "vitest";
import type { AppWorkspaceRules } from "./app-state.js";
import { polledLive } from "./testing/polled-live.js";
import { heldWorkspaceRules, ruleEdited } from "./workspace-rules-follow.js";

const WORKSPACE = "workspace-acme";
const PUSHES = "3a7e1c5b-9d2f-4b6a-8c0e-1f3a5b7c9d01";
const TESTS = "4b8f2d6c-0e3a-4c7b-9d1f-2a4b6c8d0e12";

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

function pinned(id: string, text: string, at: number): WorkspaceRuleLiveRow {
  return {
    id,
    text,
    state: WORKSPACE_RULE_STATE.PINNED,
    addedById: "user-maya",
    addedByName: "Maya Okafor",
    pinnedAt: at,
    editedById: null,
    editedByName: null,
    editedAt: null,
    sourceAgentId: null,
    sourceAgentName: null,
    sourceTaskId: null,
    sourceTaskName: null,
    createdAt: at,
    updatedAt: at,
  };
}

const STANDING: WorkspaceRuleWriteAnswer = {
  outcome: WORKSPACE_RULE_WRITTEN.ALREADY_PINNED,
  rule: {
    id: TESTS,
    text: "Run the tests before pushing.",
    state: WORKSPACE_RULE_STATE.PINNED,
    addedBy: { userId: "user-maya", name: "Maya Okafor" },
    pinnedAt: 2,
    editedBy: null,
    editedAt: null,
    source: null,
    createdAt: 2,
    updatedAt: 2,
  },
};

it.effect(
  "an edit onto another rule's words, which the service answers without writing, leaves the rule's own text standing",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const told: AppWorkspaceRules[] = [];
        const live = polledLive(["rules"]);
        const pool = yield* entityPool();

        live.set({
          rules: [
            pinned(PUSHES, "Never push to main.", 1),
            pinned(TESTS, "Run the tests before pushing.", 2),
          ],
        });

        const rules = yield* heldWorkspaceRules({
          seal: () => (poll, after) => (poll ? live.poll(after) : Effect.succeed(live.first())),
          gate: () => true,
          pool,
          tell: (held) => {
            told.push(held);
          },
          reachesWorkspace: () => true,
        });

        yield* rules.open;
        yield* rules.hold(WORKSPACE);
        yield* settled;

        const edit = declaredWrite(
          pool,
          ruleEdited(() => Effect.succeed({ answer: STANDING, written: STANDING })),
        );

        yield* edit({
          workspaceId: WORKSPACE,
          id: PUSHES,
          text: "Run the tests before pushing.",
          by: { userId: "user-ada", name: "Ada Lovelace" },
          at: 3,
        });
        yield* settled;

        expect(told.at(-1)?.[WORKSPACE]?.rows?.pinned.map((rule) => rule.text)).toEqual([
          "Never push to main.",
          "Run the tests before pushing.",
        ]);
      }),
    ),
);
