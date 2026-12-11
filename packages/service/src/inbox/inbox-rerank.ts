import type { DatabaseServices } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import {
  chiefOfStaffOf,
  membershipServedBy,
  type WorkspaceMembership,
} from "@repo/database/models/chief-of-staff";
import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { Clock, Context, Duration, Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
} from "../due-checks/due-check-handler.js";
import { memberAsksUnranked } from "./inbox-store.js";

const INBOX_RERANK = {
  WINDOW: Duration.minutes(10),
} as const;

const RANK_KEY = {
  WINDOW: "inbox-rank",
  NOW: "inbox-rank-now",
} as const;

function rerankDueAt(now: number): number {
  const window = Duration.toMillis(INBOX_RERANK.WINDOW);

  return (Math.floor(now / window) + 1) * window;
}

function rankText(unranked: number): string {
  const asks = unranked === 1 ? "1 open ask is" : `${unranked} open asks are`;

  return [
    `Your member's Inbox changed since your last ranking: ${asks} new or not ranked yet.`,
    `Read their open asks with \`${AGENT_TOOL.LIST_OPEN_ASKS}\` and pass the whole order with \`${AGENT_TOOL.RANK_INBOX}\`, most pressing first. Don't message them about it.`,
  ].join("\n\n");
}

const rankAsked = (membership: WorkspaceMembership, agentId: string, clientKey: string) =>
  Effect.gen(function* () {
    const { userId, workspaceId } = membership;
    const unranked = yield* memberAsksUnranked(userId, workspaceId, agentId);

    if (unranked === 0) return false;
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return false;

    return yield* steerAgent(
      yield* routedSessions(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      {
        text: rankText(unranked),
        clientKey,
        sender: { kind: MESSAGE_SENDER.APP },
        metadata: APP_LINE_METADATA,
        serverWords: "",
        mentionWords: "",
      },
    ).pipe(
      Effect.as(true),
      Effect.catch((refusal) =>
        Effect.as(
          Effect.logWarning(`a Chief of Staff's Inbox ranking was refused: ${refusal.error}`),
          false,
        ),
      ),
    );
  }).pipe(Effect.annotateLogs({ agentId }));

const outsideTransaction = <A, E>(work: Effect.Effect<A, E, DatabaseServices>) =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.updateContext(work, (context: Context.Context<DatabaseServices>) =>
      Context.omit(client.transactionService)(context),
    ),
  );

export const inboxRerankArmed = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const chief = yield* chiefOfStaffOf(membership);

    if (Option.isNone(chief)) return;
    const now = yield* Clock.currentTimeMillis;

    yield* outsideTransaction(
      armDueCheck({ kind: DUE_CHECK_KIND.INBOX_RANK, id: chief.value, dueAt: rerankDueAt(now) }),
    );
  });

export const inboxRankedNow = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const chief = yield* chiefOfStaffOf(membership);

    if (Option.isNone(chief)) return false;
    const now = yield* Clock.currentTimeMillis;

    return yield* rankAsked(membership, chief.value, `${RANK_KEY.NOW}:${chief.value}:${now}`);
  });

export const inboxRankDueCheck: DueCheckHandler = {
  handle: (agentId, dueAt) =>
    Effect.gen(function* () {
      const membership = yield* membershipServedBy(agentId);

      if (Option.isNone(membership)) return DUE_CHECK_SETTLED;

      const asked = yield* rankAsked(
        membership.value,
        agentId,
        `${RANK_KEY.WINDOW}:${agentId}:${dueAt}`,
      );

      return asked ? DUE_CHECK_ACTED : DUE_CHECK_SETTLED;
    }),
  overdue: () => Effect.succeed([]),
};
