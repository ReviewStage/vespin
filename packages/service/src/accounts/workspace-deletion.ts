import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { workspaceScheduledAutomations } from "@repo/database/models/automation-store";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { workspaceAgentConversations } from "@repo/database/models/workspace-store";
import { Effect } from "effect";
import { discardedWithWorkspace } from "../agents/device-discard.js";
import { deletedWithWorkspace, deploymentSandboxDeletes } from "../agents/session-sandboxes.js";
import { baseDriveName, workspaceDriveName } from "../agents/workspace-drive.js";
import { schedulesForgotten } from "../automations/automation-cadence.js";

export interface WorkspaceDeletionPending {
  readonly conversationIds: readonly string[];
  readonly sessionIds: readonly string[];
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

    return {
      conversationIds: agents.map((agent) => agent.conversationId),
      sessionIds: agents.flatMap((agent) => (agent.sessionId === null ? [] : [agent.sessionId])),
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
    yield* deletedWithWorkspace(deploymentSandboxDeletes, pending.sessionIds, pending.drives);
    yield* discardedWithWorkspace(pending.devices);
    yield* schedulesForgotten(pending.schedules);
  },
);
