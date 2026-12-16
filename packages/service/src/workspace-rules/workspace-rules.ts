import {
  addWorkspaceRule,
  approveWorkspaceRule,
  deleteWorkspaceRule,
  dismissWorkspaceRule,
  editWorkspaceRule,
  listWorkspaceRules,
  readWorkspaceRuleSources,
  type StoredWorkspaceRule,
  sameRuleWords,
  WORKSPACE_RULE_OUTCOME,
  type WorkspaceRuleOutcome,
  type WorkspaceRuleStoreEffect,
} from "@repo/database/models/workspace-rule-store";
import { readAccountNames, workspaceOf } from "@repo/database/models/workspace-store";
import {
  WORKSPACE_RULE_STATE,
  type WorkspaceRule,
  type WorkspaceRulesAnswer,
  type WorkspaceRuleWriteAnswer,
  type WorkspaceRuleWritten,
} from "@repo/features/workspace-rule-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { proposalOf, RULE_SETTLED, settleRuleAsks } from "./rule-asks.js";

const REFUSAL_OF = {
  [WORKSPACE_RULE_OUTCOME.NOT_FOUND]: HOSTED_REFUSAL.NOT_FOUND,
  [WORKSPACE_RULE_OUTCOME.FULL]: HOSTED_REFUSAL.WORKSPACE_RULES_FULL,
  [WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS]: HOSTED_REFUSAL.INVALID_REQUEST,
} as const satisfies Record<string, HostedRefusal>;

function personOf(
  userId: string | null,
  names: ReadonlyMap<string, string>,
): WorkspaceRule["addedBy"] {
  if (userId === null) return null;
  const name = names.get(userId);

  return name === undefined ? null : { userId, name };
}

function summariesOf(
  readerId: string,
  workspaceId: string,
  stored: readonly StoredWorkspaceRule[],
): WorkspaceRuleStoreEffect<readonly WorkspaceRule[]> {
  const people = stored.flatMap((rule) =>
    [rule.addedByUserId, rule.editedByUserId].filter((id) => id !== null),
  );

  return Effect.map(
    Effect.all(
      {
        names: readAccountNames(people),
        sources: readWorkspaceRuleSources(readerId, workspaceId, stored),
      },
      { concurrency: "unbounded" },
    ),
    ({ names, sources }) =>
      stored.map((rule) => ({
        id: rule.id,
        text: rule.text,
        state: rule.state,
        addedBy: personOf(rule.addedByUserId, names),
        pinnedAt: rule.pinnedAt,
        editedBy: personOf(rule.editedByUserId, names),
        editedAt: rule.editedAt,
        source: (rule.agentId === null ? undefined : sources.get(rule.agentId)) ?? null,
        createdAt: rule.createdAt,
        updatedAt: rule.updatedAt,
      })),
  );
}

function asMember<A, R>(
  userId: string,
  workspaceId: string,
  body: Effect.Effect<A, HostedRefusal, R>,
) {
  return Effect.gen(function* () {
    const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, workspaceId));

    if (Option.isNone(workspace)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return yield* body;
  });
}

function writeAnswered(
  userId: string,
  workspaceId: string,
  write: WorkspaceRuleStoreEffect<WorkspaceRuleOutcome<WorkspaceRuleWritten>>,
) {
  return asMember(
    userId,
    workspaceId,
    Effect.gen(function* () {
      const outcome = yield* hostedStoreOrUnavailable(write);

      if (!("rule" in outcome)) return yield* Effect.fail(REFUSAL_OF[outcome.kind]);

      const [rule] = yield* hostedStoreOrUnavailable(
        summariesOf(userId, workspaceId, [outcome.rule]),
      );

      if (rule === undefined) return yield* Effect.die("a written rule reads back");

      return { outcome: outcome.kind, rule } satisfies WorkspaceRuleWriteAnswer;
    }),
  );
}

export function readWorkspaceRules(userId: string, workspaceId: string) {
  return asMember(
    userId,
    workspaceId,
    hostedStoreOrUnavailable(
      Effect.gen(function* () {
        const summaries = yield* summariesOf(
          userId,
          workspaceId,
          yield* listWorkspaceRules(workspaceId),
        );

        return {
          pinned: summaries.filter((rule) => rule.state === WORKSPACE_RULE_STATE.PINNED),
          proposed: summaries.filter((rule) => rule.state === WORKSPACE_RULE_STATE.PROPOSED),
        } satisfies WorkspaceRulesAnswer;
      }),
    ),
  );
}

function settledAfter<A, E, R>(
  workspaceId: string,
  find: (rule: StoredWorkspaceRule) => boolean,
  write: Effect.Effect<A, E, R>,
  reason: (answer: A) => (typeof RULE_SETTLED)[keyof typeof RULE_SETTLED] | undefined,
) {
  return Effect.gen(function* () {
    const proposal = yield* hostedStoreOrUnavailable(proposalOf(workspaceId, find));
    const answer = yield* write;
    const settled = reason(answer);

    if (settled !== undefined) yield* settleRuleAsks(proposal, settled);

    return answer;
  });
}

const PINNED = (answer: WorkspaceRuleWriteAnswer) =>
  answer.rule.state === WORKSPACE_RULE_STATE.PINNED ? RULE_SETTLED.PINNED : undefined;

const DISMISSED = () => RULE_SETTLED.DISMISSED;

const EDITED = (answer: WorkspaceRuleWriteAnswer) =>
  answer.rule.state === WORKSPACE_RULE_STATE.PINNED ? RULE_SETTLED.PINNED : RULE_SETTLED.EDITED;

export function addRule(userId: string, workspaceId: string, text: string) {
  return settledAfter(
    workspaceId,
    (rule) => sameRuleWords(rule.text, text),
    writeAnswered(userId, workspaceId, addWorkspaceRule(workspaceId, userId, text)),
    PINNED,
  );
}

export function editRule(userId: string, workspaceId: string, id: string, text: string) {
  return settledAfter(
    workspaceId,
    (rule) => rule.id === id,
    writeAnswered(userId, workspaceId, editWorkspaceRule(workspaceId, userId, id, text)),
    EDITED,
  );
}

export function approveRule(
  userId: string,
  workspaceId: string,
  id: string,
  text: string | undefined,
) {
  return settledAfter(
    workspaceId,
    (rule) => rule.id === id,
    writeAnswered(userId, workspaceId, approveWorkspaceRule(workspaceId, userId, id, text)),
    PINNED,
  );
}

export function deleteRule(userId: string, workspaceId: string, id: string) {
  return settledAfter(
    workspaceId,
    (rule) => rule.id === id,
    writeAnswered(userId, workspaceId, deleteWorkspaceRule(workspaceId, id)),
    DISMISSED,
  );
}

export function dismissRule(userId: string, workspaceId: string, id: string) {
  return settledAfter(
    workspaceId,
    (rule) => rule.id === id,
    writeAnswered(userId, workspaceId, dismissWorkspaceRule(workspaceId, id)),
    DISMISSED,
  );
}
