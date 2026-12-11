import { sessionSandboxesOf } from "@repo/database/models/agent-session-sandboxes";
import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { workspaceScheduledAutomations } from "@repo/database/models/automation-store";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { workspaceAgentConversations } from "@repo/database/models/workspace-store";
import { Effect } from "effect";
import { ACTIVE_SANDBOX_PROVIDER } from "../agents/agent-sandbox-open.js";
import { discardedWithWorkspace } from "../agents/device-discard.js";
import {
  deletedWithWorkspace,
  deploymentSandboxDeletes,
  type SessionSandbox,
} from "../agents/session-sandboxes.js";
import { baseDriveName, workspaceDriveName } from "../agents/workspace-drive.js";
import { schedulesForgotten } from "../automations/automation-cadence.js";

export interface WorkspaceDeletionPending {
  readonly conversationIds: readonly string[];
  readonly sessions: readonly SessionSandbox[];
  readonly drives: readonly string[];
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
      drives: [
        ...new Set(
          agents.flatMap((agent) =>
            agent.repository === null ? [] : [baseDriveName(organizationId, agent.repository)],
          ),
        ),
        workspaceDriveName(organizationId),
      ],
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
    yield* deletedWithWorkspace(deploymentSandboxDeletes, pending.sessions, pending.drives);
    yield* discardedWithWorkspace(pending.devices);
    yield* schedulesForgotten(pending.schedules);
  },
);
