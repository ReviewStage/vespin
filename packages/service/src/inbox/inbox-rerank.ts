import { readAgent } from "@repo/database/models/agent-store";
import { chiefOfStaffOf, type WorkspaceMembership } from "@repo/database/models/chief-of-staff";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { Clock, Effect, Option } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { DUE_CHECK_SETTLED, type DueCheckHandler } from "../due-checks/due-check-handler.js";
import { memberAsksUnranked } from "./inbox-store.js";

const RANK_NOW_KEY = "inbox-rank-now";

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

export const inboxRerankArmed = (_membership: WorkspaceMembership) => Effect.void;

export const inboxRankedNow = (membership: WorkspaceMembership) =>
  Effect.gen(function* () {
    const chief = yield* chiefOfStaffOf(membership);

    if (Option.isNone(chief)) return false;
    const now = yield* Clock.currentTimeMillis;

    return yield* rankAsked(membership, chief.value, `${RANK_NOW_KEY}:${chief.value}:${now}`);
  });

export const inboxRankDueCheck: DueCheckHandler = {
  handle: () => Effect.succeed(DUE_CHECK_SETTLED),
  overdue: () => Effect.succeed([]),
};
