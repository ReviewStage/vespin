import type { DatabaseServices } from "@repo/database/core/query";
import {
  type Agent,
  readAgentRouting,
  recordAgentNativeSession,
} from "@repo/database/models/agent-store";
import { cancelAgentWakeup } from "@repo/database/models/agent-wakeups";
import { DispatchClaimHeld, underDispatchClaim } from "@repo/database/models/dispatch-claim";
import { latestTurnsOf } from "@repo/database/models/message-reads";
import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import type { StoreWriter } from "@repo/database/models/writer";
import { Effect, Option, Result } from "effect";
import { SqlClient } from "effect/sql";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { admitsPlanWriter, controlsAgent } from "../agent-reach.js";
import { harnessOf } from "./native-runtime.js";
import { runnerHalted } from "./runtime-sessions.js";

export const clearedAgent = /* @__PURE__ */ Effect.fn("web/clearedAgent")(function* (
  writer: Effect.Effect<StoreWriter>,
  account: string,
  agent: Agent,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices> {
  if (!controlsAgent(account, agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* admitsPlanWriter(account, agent);

  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const target = { userId: agent.userId, conversationId: agent.conversationId };
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(agent.userId, agent.id));
  const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

  if (runtime === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  const cleared = Effect.gen(function* () {
    const latest = yield* hostedStoreOrUnavailable(
      latestTurnsOf(agent.userId, [agent.conversationId]),
    );

    if (latest.get(agent.conversationId)?.settledAt === null) {
      return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
    }

    const sessionId = yield* hostedStoreOrUnavailable(recordedRuntimeSession(target));

    if (sessionId !== undefined && !(yield* runnerHalted(agent, runtime, sessionId))) {
      return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
    }

    const store = yield* writer;

    const letGo = Effect.gen(function* () {
      const marked = yield* store.markSessionCleared(target);

      if (Result.isFailure(marked)) return marked;
      yield* cancelAgentWakeup(agent.id);
      yield* recordAgentNativeSession(agent.userId, agent.id, null);

      return marked;
    });

    const client = yield* SqlClient.SqlClient;
    const marked = yield* hostedStoreOrUnavailable(client.withTransaction(letGo));

    if (Result.isFailure(marked)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  });

  yield* underDispatchClaim(agent.conversationId, cleared).pipe(
    Effect.mapError((failure) => {
      if (failure instanceof DispatchClaimHeld) return HOSTED_REFUSAL.AGENT_NOT_READY;

      return "_tag" in failure ? HOSTED_REFUSAL.UNAVAILABLE : failure;
    }),
  );
});
