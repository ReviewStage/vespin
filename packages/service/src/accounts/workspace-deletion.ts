import { sessionSandboxesOf } from "@repo/database/models/agent-session-sandboxes";
import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { workspaceScheduledAutomations } from "@repo/database/models/automation-store";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { workspaceSeedOf } from "@repo/database/models/workspace-seeds";
import { workspaceAgentConversations } from "@repo/database/models/workspace-store";
import { Effect, Option } from "effect";
import { ACTIVE_SANDBOX_PROVIDER } from "../agents/agent-sandbox-open.js";
import { discardedWithWorkspace } from "../agents/device-discard.js";
import {
  deletedWithWorkspace,
  deploymentSandboxDeletes,
  type SessionSandbox,
  type WorkspaceSeedLeft,
} from "../agents/session-sandboxes.js";
import { workspaceSeedBuilderName } from "../agents/workspace-drive.js";
import { schedulesForgotten } from "../automations/automation-cadence.js";

export interface WorkspaceDeletionPending {
  readonly conversationIds: readonly string[];
  readonly sessions: readonly SessionSandbox[];
  readonly seed: WorkspaceSeedLeft;
  readonly devices: readonly {
    readonly userId: string;
    readonly agentId: string;
    readonly deviceId: string;
  }[];
  readonly schedules: readonly { readonly id: string; readonly organizationId: string }[];
}

export const beforeWorkspaceDeletion = /* @__PURE__ */ Effect.fn("web/beforeWorkspaceDeletion")(
  function* (organizationId: string) {
    const agents = yield* workspaceAgentConversations(organizationId);
    const schedules = yield* workspaceScheduledAutomations(organizationId);
    const seed = yield* workspaceSeedOf(organizationId);

    const sessionIds = agents.flatMap((agent) =>
      agent.sessionId === null ? [] : [agent.sessionId],
    );

    const instances = new Map(
      (yield* sessionSandboxesOf(sessionIds)).flatMap((stored) =>
        stored.provider === ACTIVE_SANDBOX_PROVIDER ? [[stored.sessionId, stored]] : [],
      ),
    );

    return {
      conversationIds: agents.map((agent) => agent.conversationId),
      sessions: sessionIds.map((sessionId) => ({
        sessionId,
        instanceId: instances.get(sessionId)?.instanceId,
        savedAs: instances.get(sessionId)?.snapshotId ?? undefined,
      })),
      seed: {
        builder: workspaceSeedBuilderName(organizationId),
        snapshotId: Option.getOrUndefined(Option.map(seed, (each) => each.snapshotId)),
      },
      devices: agents.flatMap(({ userId, agentId, deviceId }) =>
        deviceId === null ? [] : [{ userId, agentId, deviceId }],
      ),
      schedules,
    } satisfies WorkspaceDeletionPending;
  },
);

export const afterWorkspaceDeletion = /* @__PURE__ */ Effect.fn("web/afterWorkspaceDeletion")(
  function* (pending: WorkspaceDeletionPending) {
    yield* deleteConversations(pending.conversationIds).pipe(
      Effect.catch((failure) =>
        Effect.logError(
          "The workspace's deletion left its agents' conversations standing",
          failure,
        ),
      ),
    );
    yield* attachmentBlobPurgeNudged;
    yield* deletedWithWorkspace(deploymentSandboxDeletes, pending.sessions, pending.seed);
    yield* discardedWithWorkspace(pending.devices);
    yield* schedulesForgotten(pending.schedules);
  },
);
