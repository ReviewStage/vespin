import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { listAgents } from "@repo/database/models/agent-store";
import { deleteTaskCommitted } from "@repo/database/models/task-store";
import type { StoreWriter } from "@repo/database/models/writer";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { startedBlank } from "../agents/coder-host/status.js";
import { everyStoppedForGood, standsStopped } from "../agents/coder-host/stop.js";
import { hostVmsDeletedWithAgents } from "../agents/device-discard.js";
import { retiredBeforeDelete, retiringReach } from "../agents/retire-sessions.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { taskThreadMembers } from "../inbox/inbox-store.js";
import { refreshLiveActivitiesAfterResponse } from "../push/live-activities.js";

const threadMembersBeforeDelete = (taskId: string) =>
  taskThreadMembers(taskId).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a deleted task's thread members were not read: ${failure._tag}`),
        [],
      ),
    ),
  );

export const deleteTaskStoppingAgents = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  taskId: string,
): Effect.fn.Return<
  { readonly txid: string },
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const retiring = yield* retiringReach(db.userId);

  const agents = yield* hostedStoreOrUnavailable(
    listAgents(db.userId, taskId, { includeArchived: true }),
  );

  yield* everyStoppedForGood(writer, db.userId, agents);
  yield* hostedStoreOrUnavailable(
    retiredBeforeDelete(retiring)(agents.map(({ conversationId }) => conversationId)),
  );
  const stopped = new Set(agents.map(({ id }) => id));
  const members = yield* threadMembersBeforeDelete(taskId);

  const deleted = yield* hostedStoreOrUnavailable(
    deleteTaskCommitted(db, taskId, { stoppedAgentIds: stopped }).pipe(
      Effect.catchTag("TaskAgentUnstopped", () => Effect.succeed(undefined)),
    ),
  );

  if (deleted === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

  if (Option.isNone(deleted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* refreshLiveActivitiesAfterResponse(members);
  yield* hostVmsDeletedWithAgents(agents);

  return deleted.value;
});

export const deleteTaskOfStoppedAgents = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  taskId: string,
): Effect.fn.Return<
  { readonly txid: string },
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient | SandboxRegistry
> {
  const retiring = yield* retiringReach(db.userId);

  const agents = yield* hostedStoreOrUnavailable(
    listAgents(db.userId, taskId, { includeArchived: true }),
  );

  const stopped = yield* hostedStoreOrUnavailable(
    standsStopped(
      agents.map((agent) => ({
        id: agent.id,
        conversationId: agent.conversationId,
        createdAt: agent.createdAt,
        blank: startedBlank(agent),
      })),
    ),
  );

  if (!stopped) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  const members = yield* threadMembersBeforeDelete(taskId);

  const deleted = yield* hostedStoreOrUnavailable(
    deleteTaskCommitted(db, taskId, {
      stoppedAgentIds: new Set(agents.map(({ id }) => id)),
      standing: { standsStopped, beforeDelete: retiredBeforeDelete(retiring) },
    }).pipe(Effect.catchTag("TaskAgentUnstopped", () => Effect.succeed(undefined))),
  );

  if (deleted === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

  if (Option.isNone(deleted)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  yield* refreshLiveActivitiesAfterResponse(members);
  yield* hostVmsDeletedWithAgents(agents);

  return deleted.value;
});
