import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { findFromMessage } from "@repo/database/models/from-message";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { FromMessage } from "@repo/features/manager-chat-live";
import { Effect, Option } from "effect";
import { runningTurnOf } from "./manager-chat-row.js";

export function fromMessageOf(
  caller: Agent | undefined,
  named: string | undefined,
): Effect.Effect<FromMessage | undefined, StoreFailure, DatabaseServices> {
  if (caller?.kind !== AGENT_KIND.MANAGER) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const turnId = yield* runningTurnOf(caller);

    const found = yield* findFromMessage(
      { userId: caller.userId, agentId: caller.id, conversationId: caller.conversationId },
      { turnId, named },
    );

    return Option.getOrUndefined(found);
  });
}
