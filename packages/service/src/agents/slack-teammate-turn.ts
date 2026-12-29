import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { RUNNING_TURN_STATUSES } from "@repo/database/models/agent-store";
import { latestTurnOf, turnSlackWritersOf } from "@repo/database/models/message-reads";
import type { ConversationTarget } from "@repo/database/models/writer";
import { Effect } from "effect";
import { logStoreFailure } from "../http/store-failure.js";

export const SLACK_TEAMMATE = {
  COLLEAGUE: "colleague",
  NO_ACCOUNT: "no-account",
} as const;

export type SlackTeammateKind = (typeof SLACK_TEAMMATE)[keyof typeof SLACK_TEAMMATE];

export function heardSlackTeammate(
  target: ConversationTarget,
): Effect.Effect<SlackTeammateKind | undefined, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turn = yield* latestTurnOf(target.userId, target.conversationId);

    if (turn === undefined || !RUNNING_TURN_STATUSES.has(turn.status)) return undefined;
    const writers = yield* turnSlackWritersOf(target, turn.id);

    if (writers.length === 0) return undefined;

    return writers.every(({ linked }) => linked)
      ? SLACK_TEAMMATE.COLLEAGUE
      : SLACK_TEAMMATE.NO_ACCOUNT;
  });
}

export function heardSlackTeammateOrUnread(
  target: ConversationTarget,
): Effect.Effect<SlackTeammateKind | undefined, never, DatabaseServices> {
  return heardSlackTeammate(target).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => SLACK_TEAMMATE.NO_ACCOUNT),
  );
}
