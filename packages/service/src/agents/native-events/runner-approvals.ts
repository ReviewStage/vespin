import {
  APPROVAL_BY,
  APPROVAL_DECISION,
  APPROVAL_INPUT,
  type ApprovalBy,
  type ApprovalDecision,
  RUNNER_EVENT,
  RunnerApprovalRequestedSchema,
  RunnerApprovalResolvedSchema,
} from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { addAllowedCommand } from "@repo/database/models/account-allowed-commands";
import { recordApprovalAsked, settleApprovalByRunner } from "@repo/database/models/agent-approvals";
import {
  type AgentPendingApproval,
  APPROVAL_ANSWER,
  APPROVAL_BOUNDS,
  APPROVAL_SETTLED_BY,
  APPROVAL_STATUS,
  APPROVAL_STATUS_OF_ANSWER,
  type ApprovalAnswer,
  type ApprovalSettledBy,
  type ApprovalStatus,
  agentPendingApprovalSchema,
} from "@repo/features/agent-approval-wire";
import { CommandPrefixSchema, cutText, type WireBoundaryInput, type WireValue } from "@repo/wire";
import { Array as Arr, Effect, Option, Predicate, Schema } from "effect";

const ANSWER_OF_DECISION = {
  [APPROVAL_DECISION.ALLOW]: APPROVAL_ANSWER.ALLOW,
  [APPROVAL_DECISION.ALLOW_FOR_AGENT]: APPROVAL_ANSWER.ALLOW_FOR_AGENT,
  [APPROVAL_DECISION.DENY]: APPROVAL_ANSWER.DENY,
} as const satisfies Record<ApprovalDecision, ApprovalAnswer>;

export const DECISION_OF_ANSWER = {
  [APPROVAL_ANSWER.ALLOW]: APPROVAL_DECISION.ALLOW,
  [APPROVAL_ANSWER.ALLOW_FOR_AGENT]: APPROVAL_DECISION.ALLOW_FOR_AGENT,
  [APPROVAL_ANSWER.DENY]: APPROVAL_DECISION.DENY,
} as const satisfies Record<ApprovalAnswer, ApprovalDecision>;

const SETTLED_BY_OF_RUNNER = {
  [APPROVAL_BY.MEMBER]: APPROVAL_SETTLED_BY.MEMBER,
  [APPROVAL_BY.MESSAGE]: APPROVAL_SETTLED_BY.MESSAGE,
  [APPROVAL_BY.ABORTED]: APPROVAL_SETTLED_BY.STOP,
  [APPROVAL_BY.ENDED]: APPROVAL_SETTLED_BY.ENDED,
} as const satisfies Record<ApprovalBy, ApprovalSettledBy>;

const UNDECIDED: ReadonlySet<ApprovalBy> = new Set([APPROVAL_BY.ABORTED, APPROVAL_BY.ENDED]);

const MAX_INPUT_DEPTH = 6;

const readAsked = Schema.decodeUnknownOption(RunnerApprovalRequestedSchema);

const readResolved = Schema.decodeUnknownOption(RunnerApprovalResolvedSchema);

const readInput = Schema.decodeUnknownOption(agentPendingApprovalSchema.fields.input);

const readPrefix = Schema.decodeUnknownOption(CommandPrefixSchema);

const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;

const APPROVAL_EVENTS: ReadonlySet<unknown> = new Set([
  RUNNER_EVENT.APPROVAL_REQUESTED,
  RUNNER_EVENT.APPROVAL_RESOLVED,
]);

function wellFormed(text: string): string {
  return text.replace(LONE_SURROGATE, "\uFFFD");
}

function cutWellFormed(text: string, max: number): string {
  return wellFormed(cutText(text, max));
}

function cutValue<Value>(value: Value, depth: number): WireBoundaryInput {
  if (Predicate.isString(value)) return cutWellFormed(value, APPROVAL_INPUT.TEXT_MAX);

  if (!Predicate.isObjectOrArray(value)) {
    // SAFETY: a call's input arrives as JSON, so what is no string and no record or list is a JSON scalar, which `readInput` checks.
    return value as WireBoundaryInput;
  }

  if (depth >= MAX_INPUT_DEPTH) return null;

  if (Arr.isArray(value)) {
    return value.slice(0, APPROVAL_INPUT.ITEMS_MAX).map((each) => cutValue(each, depth + 1));
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, each]) => [wellFormed(key), cutValue(each, depth + 1)]),
  );
}

export function keptApprovalInput(
  input: (typeof RunnerApprovalRequestedSchema.Type)["input"],
): AgentPendingApproval["input"] {
  const cut = readInput(cutValue(input, 0));

  if (Option.isNone(cut)) return {};

  return new TextEncoder().encode(JSON.stringify(cut.value)).length >
    APPROVAL_BOUNDS.MAX_INPUT_BYTES
    ? {}
    : cut.value;
}

function statusOfResolved(by: ApprovalBy, decision: ApprovalDecision): ApprovalStatus {
  return UNDECIDED.has(by)
    ? APPROVAL_STATUS.EXPIRED
    : APPROVAL_STATUS_OF_ANSWER[ANSWER_OF_DECISION[decision]];
}

export function isApprovalEvent(message: WireValue): boolean {
  return Predicate.isObject(message) && "type" in message && APPROVAL_EVENTS.has(message.type);
}

export function landApprovalEvent(
  conversationId: string,
  runningTurnId: string | undefined,
  message: WireValue,
  now: number,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const at = new Date(now);
    const asked = readAsked(message);

    if (Option.isSome(asked)) {
      if (runningTurnId === undefined) {
        yield* Effect.logWarning("runner-events: an ask came with no turn running").pipe(
          Effect.annotateLogs({ conversationId }),
        );

        return;
      }

      const ask = asked.value;
      yield* recordApprovalAsked({
        conversationId,
        turnId: runningTurnId,
        requestId: ask.requestId,
        toolUseId: wellFormed(ask.toolUseId),
        subagentId: ask.agentId === undefined ? null : wellFormed(ask.agentId),
        toolName: cutWellFormed(ask.toolName, APPROVAL_BOUNDS.MAX_TEXT_CHARS),
        title: cutWellFormed(ask.title, APPROVAL_BOUNDS.MAX_TEXT_CHARS),
        description:
          ask.description === undefined
            ? null
            : cutWellFormed(ask.description, APPROVAL_BOUNDS.MAX_TEXT_CHARS),
        input: keptApprovalInput(ask.input),
        commandPrefix: Option.getOrNull(readPrefix(ask.commandPrefix)),
        at,
      });

      return;
    }

    const resolved = readResolved(message);

    if (Option.isNone(resolved)) return;
    const { requestId, decision, by } = resolved.value;
    const status = statusOfResolved(by, decision);

    const settled = yield* settleApprovalByRunner({
      conversationId,
      requestId,
      status,
      settledBy: SETTLED_BY_OF_RUNNER[by],
      at,
    });

    if (status !== APPROVAL_STATUS.ALLOWED_FOR_AGENT || Option.isNone(settled)) return;
    const { agentId, decidedByUserId, commandPrefix, first } = settled.value;
    const prefix = readPrefix(commandPrefix);

    if (!first || decidedByUserId === null || Option.isNone(prefix)) return;
    yield* addAllowedCommand(yield* memberDb(decidedByUserId), {
      prefix: prefix.value,
      agentId,
      at,
    });
  });
}
