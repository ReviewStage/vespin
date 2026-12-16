import { readVisibleAgent } from "@repo/database/models/agent-store";
import { INBOX_REPLY, type InboxAnswers, type InboxAsk } from "@repo/features/inbox-wire";
import { WORKSPACE_RULE_BOUNDS } from "@repo/features/workspace-rule-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { readInboxItem } from "../inbox/inbox-store.js";
import { proposalOf, proposedRuleText, RULE_CHOICE } from "./rule-asks.js";
import { approveRule, dismissRule } from "./workspace-rules.js";

const goneIsSettled = <A, R>(write: Effect.Effect<A, HostedRefusal, R>) =>
  write.pipe(
    Effect.asVoid,
    Effect.catchIf(
      (refusal) => refusal.error === HOSTED_REFUSAL.NOT_FOUND.error,
      () => Effect.void,
    ),
  );

export const ruleAnswerWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  itemId: string,
  ask: InboxAsk,
  answers: InboxAnswers,
  words: string,
) {
  const proposed = proposedRuleText(ask);
  const [choice] = answers.reply === INBOX_REPLY.CHOSE ? (answers.choices ?? []) : [];

  if (proposed === undefined || choice === undefined) return Effect.void;
  const edited = words.trim();

  if (
    choice === RULE_CHOICE.EDIT &&
    (edited === "" || edited.length > WORKSPACE_RULE_BOUNDS.MAX_CHARS)
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const stored = yield* hostedStoreOrUnavailable(readInboxItem(userId, itemId));

  if (Option.isNone(stored)) return Effect.void;

  const agent = yield* hostedStoreOrUnavailable(
    readVisibleAgent(userId, stored.value.item.agentId),
  );

  if (Option.isNone(agent)) return Effect.void;
  const workspaceId = agent.value.organizationId;

  const proposal = yield* hostedStoreOrUnavailable(
    proposalOf(workspaceId, (rule) => rule.agentId === agent.value.id && rule.text === proposed),
  );

  if (proposal === undefined) return Effect.void;

  switch (choice) {
    case RULE_CHOICE.PIN:
      return goneIsSettled(approveRule(userId, workspaceId, proposal.id, undefined));
    case RULE_CHOICE.EDIT:
      return goneIsSettled(approveRule(userId, workspaceId, proposal.id, edited));
    case RULE_CHOICE.NOT_NOW:
      return goneIsSettled(dismissRule(userId, workspaceId, proposal.id));
    default:
      return Effect.void;
  }
});
