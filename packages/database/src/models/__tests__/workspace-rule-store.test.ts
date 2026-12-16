import { describe, expect, it } from "@effect/vitest";
import { WORKSPACE_RULE_BOUNDS } from "@repo/features/workspace-rule-wire";
import { eq } from "drizzle-orm";
import { Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openWorkspace,
} from "../../testing/index.js";
import { WORKSPACE_RULE_STATE } from "../../workspace-rule-vocabulary.js";
import {
  addWorkspaceRule,
  approveWorkspaceRule,
  deleteWorkspaceRule,
  dismissWorkspaceRule,
  editWorkspaceRule,
  listPinnedWorkspaceRules,
  listProposedWorkspaceRules,
  proposeWorkspaceRule,
  WORKSPACE_RULE_OUTCOME,
  type WorkspaceRuleOutcome,
} from "../workspace-rule-store.js";

const SCREENSHOTS = "Every UI change comes with screenshots, taken on fixture data.";

const DEPENDENCIES = "Ask before adding a new dependency to any package.";

const TESTS = "Run the tests for the files you changed before pushing.";

const openTeam = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);

  return { owner, teammate, workspaceId };
});

function ruleId(outcome: WorkspaceRuleOutcome): string {
  if (!("rule" in outcome)) throw new Error(`nothing was written: ${outcome.kind}`);

  return outcome.rule.id;
}

const later = TestClock.adjust(Duration.seconds(1));

const textsOf = (rules: readonly { readonly text: string }[]) => rules.map((rule) => rule.text);

it.layer(getTestDB())("the workspace's pinned rules", (it) => {
  describe("isolation", () => {
    it.effect(
      "another workspace never lists, edits, approves, dismisses, or deletes a rule, nor names its agent as a source",
      () =>
        Effect.gen(function* () {
          const { owner, workspaceId } = yield* openTeam;
          const elsewhere = yield* openWorkspace(owner);
          const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
          const pinned = ruleId(yield* addWorkspaceRule(workspaceId, owner, SCREENSHOTS));

          const proposed = ruleId(
            yield* proposeWorkspaceRule(workspaceId, DEPENDENCIES, { agentId }),
          );

          expect(yield* listPinnedWorkspaceRules(elsewhere)).toEqual([]);
          expect(yield* listProposedWorkspaceRules(elsewhere)).toEqual([]);
          expect(
            [
              yield* editWorkspaceRule(elsewhere, owner, pinned, TESTS),
              yield* approveWorkspaceRule(elsewhere, owner, proposed),
              yield* dismissWorkspaceRule(elsewhere, proposed),
              yield* deleteWorkspaceRule(elsewhere, pinned),
              yield* proposeWorkspaceRule(elsewhere, TESTS, { agentId }),
              yield* addWorkspaceRule(elsewhere, owner, TESTS, { agentId }),
            ].map((outcome) => outcome.kind),
          ).toEqual(Array(6).fill(WORKSPACE_RULE_OUTCOME.NOT_FOUND));

          expect(textsOf(yield* listPinnedWorkspaceRules(workspaceId))).toEqual([SCREENSHOTS]);
          expect(textsOf(yield* listProposedWorkspaceRules(workspaceId))).toEqual([DEPENDENCIES]);
          expect(yield* listPinnedWorkspaceRules(elsewhere)).toEqual([]);
          expect(yield* listProposedWorkspaceRules(elsewhere)).toEqual([]);
        }),
    );
  });

  it.effect(
    "at 25 pinned rules another pin or approval is refused and nothing is deleted to make room, while a proposal is still taken",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, workspaceId } = yield* openTeam;
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

        const pinned = yield* Effect.forEach(
          Array.from({ length: WORKSPACE_RULE_BOUNDS.MAX_PINNED }, (_, index) => `Rule ${index}`),
          (text) => Effect.map(addWorkspaceRule(workspaceId, owner, text), ruleId),
        );

        const proposal = yield* proposeWorkspaceRule(workspaceId, TESTS, { agentId });
        const added = yield* addWorkspaceRule(workspaceId, teammate, SCREENSHOTS);
        const approved = yield* approveWorkspaceRule(workspaceId, teammate, ruleId(proposal));

        expect([proposal.kind, added.kind, approved.kind]).toEqual([
          WORKSPACE_RULE_OUTCOME.PROPOSED,
          WORKSPACE_RULE_OUTCOME.FULL,
          WORKSPACE_RULE_OUTCOME.FULL,
        ]);
        expect(
          (yield* listPinnedWorkspaceRules(workspaceId)).map((rule) => rule.id).sort(),
        ).toEqual([...pinned].sort());
        expect(textsOf(yield* listProposedWorkspaceRules(workspaceId))).toEqual([TESTS]);

        yield* deleteWorkspaceRule(workspaceId, pinned[0] ?? "");

        expect((yield* approveWorkspaceRule(workspaceId, teammate, ruleId(proposal))).kind).toBe(
          WORKSPACE_RULE_OUTCOME.PINNED,
        );
      }),
  );

  it.effect(
    "pinned rules list in the order they were pinned, an edit keeps a rule's place, and an approval records its approver beside the agent and task it came from",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, teammate, workspaceId } = yield* openTeam;
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

        const [agent] = yield* db
          .select({ taskId: agentTable.taskId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        const proposed = ruleId(yield* proposeWorkspaceRule(workspaceId, TESTS, { agentId }));
        yield* later;
        const first = ruleId(yield* addWorkspaceRule(workspaceId, owner, SCREENSHOTS));
        yield* later;
        yield* addWorkspaceRule(workspaceId, owner, DEPENDENCIES);
        yield* later;
        yield* editWorkspaceRule(workspaceId, teammate, first, `${SCREENSHOTS} Always.`);
        yield* later;
        yield* approveWorkspaceRule(workspaceId, teammate, proposed);

        const rules = yield* listPinnedWorkspaceRules(workspaceId);

        expect(textsOf(rules)).toEqual([`${SCREENSHOTS} Always.`, DEPENDENCIES, TESTS]);
        expect(rules[0]).toMatchObject({ addedByUserId: owner, editedByUserId: teammate });
        expect(rules[2]).toMatchObject({
          state: WORKSPACE_RULE_STATE.PINNED,
          addedByUserId: teammate,
          agentId,
          taskId: agent?.taskId,
        });
        expect(yield* listProposedWorkspaceRules(workspaceId)).toEqual([]);
      }),
  );

  it.effect(
    "a proposal or an edit in another rule's words is answered with that rule, a dismissal takes a proposal and never a pinned rule, and over-long words are refused",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId } = yield* openTeam;
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const pinned = ruleId(yield* addWorkspaceRule(workspaceId, owner, SCREENSHOTS));

        const again = yield* proposeWorkspaceRule(workspaceId, SCREENSHOTS.toUpperCase(), {
          agentId,
        });

        const proposed = ruleId(yield* proposeWorkspaceRule(workspaceId, TESTS, { agentId }));
        yield* later;
        const second = ruleId(yield* addWorkspaceRule(workspaceId, owner, DEPENDENCIES));
        const edited = yield* editWorkspaceRule(workspaceId, owner, second, `${SCREENSHOTS}.`);
        const tooLong = "x".repeat(WORKSPACE_RULE_BOUNDS.MAX_CHARS + 1);

        expect(again).toMatchObject({
          kind: WORKSPACE_RULE_OUTCOME.ALREADY_PINNED,
          rule: { id: pinned },
        });
        expect(edited).toMatchObject({
          kind: WORKSPACE_RULE_OUTCOME.ALREADY_PINNED,
          rule: { id: pinned },
        });
        expect(
          [
            yield* dismissWorkspaceRule(workspaceId, pinned),
            yield* dismissWorkspaceRule(workspaceId, proposed),
            yield* addWorkspaceRule(workspaceId, owner, tooLong),
            yield* editWorkspaceRule(workspaceId, owner, pinned, tooLong),
          ].map((outcome) => outcome.kind),
        ).toEqual([
          WORKSPACE_RULE_OUTCOME.NOT_FOUND,
          WORKSPACE_RULE_OUTCOME.REMOVED,
          WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS,
          WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS,
        ]);
        expect(textsOf(yield* listPinnedWorkspaceRules(workspaceId))).toEqual([
          SCREENSHOTS,
          DEPENDENCIES,
        ]);
        expect(yield* listProposedWorkspaceRules(workspaceId)).toEqual([]);
      }),
  );
});
