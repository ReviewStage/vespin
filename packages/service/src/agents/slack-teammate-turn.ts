import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { RUNNING_TURN_STATUSES } from "@repo/database/models/agent-store";
import { latestTurnsOf, turnSendersOf } from "@repo/database/models/message-reads";
import type { ConversationTarget } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { Effect } from "effect";
import { logStoreFailure } from "../http/store-failure.js";

export function heardSlackTeammate(
  target: ConversationTarget,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turn = (yield* latestTurnsOf(target.userId, [target.conversationId])).get(
      target.conversationId,
    );

    if (turn === undefined || !RUNNING_TURN_STATUSES.has(turn.status)) return false;
    const senders = yield* turnSendersOf(target.userId, target.conversationId, turn.id);

    return senders.has(MESSAGE_SENDER.SLACK);
  });
}

export function heardSlackTeammateOrUnread(
  target: ConversationTarget,
): Effect.Effect<boolean, never, DatabaseServices> {
  return heardSlackTeammate(target).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => true),
  );
}
