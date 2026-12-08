import { sessionSandboxesOf } from "@repo/database/models/agent-session-sandboxes";
import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { workspaceScheduledAutomations } from "@repo/database/models/automation-store";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import { workspaceSeedsIn } from "@repo/database/models/workspace-seeds";
import { workspaceAgentConversations } from "@repo/database/models/workspace-store";
import { SandboxRegistry } from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect, Option } from "effect";
import { discardedWithWorkspace } from "../agents/device-discard.js";
import { agentSandboxPlacement } from "../agents/sandbox-placement.js";
import {
  deletedWithWorkspace,
  deploymentSandboxDeletes,
  type SessionSandbox,
  type WorkspaceSeedLeft,
} from "../agents/session-sandboxes.js";
import { schedulesForgotten } from "../automations/automation-cadence.js";

const onHostVm = (agent: { readonly sandboxProvider: string | null }) =>
  agent.sandboxProvider === SANDBOX_PROVIDER.HOST;

export interface WorkspaceDeletionPending {
  readonly conversationIds: readonly string[];
  readonly sessions: readonly SessionSandbox[];
  readonly seeds: readonly WorkspaceSeedLeft[];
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
    const { namespace } = yield* SandboxRegistry;
    const seeds = yield* workspaceSeedsIn(organizationId, namespace);

    const sandboxed = agents.filter((agent) => agent.deviceId === null || onHostVm(agent));

    const sessionIds = sandboxed.flatMap((agent) =>
      agent.sessionId === null ? [] : [agent.sessionId],
    );

    const placements = new Map(
      yield* Effect.forEach(sandboxed.filter(onHostVm), (agent) =>
        Effect.map(
          Effect.option(agentSandboxPlacement(agent.agentId)),
          (placement) => [agent.sessionId, Option.getOrUndefined(placement)] as const,
        ),
      ),
    );

    const sessions = (yield* sessionSandboxesOf(sessionIds)).flatMap((stored) =>
      stored.namespace === namespace
        ? [
            {
              sessionId: stored.sessionId,
              provider: stored.provider,
              instanceId: stored.instanceId,
              savedAs: stored.snapshotId ?? undefined,
              placement: placements.get(stored.sessionId),
            },
          ]
        : [],
    );

    return {
      conversationIds: agents.map((agent) => agent.conversationId),
      sessions,
      seeds: seeds.map(({ provider, snapshotId }) => ({ provider, snapshotId })),
      devices: agents.flatMap((agent) =>
        agent.deviceId === null || onHostVm(agent)
          ? []
          : [{ userId: agent.userId, agentId: agent.agentId, deviceId: agent.deviceId }],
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
    yield* deletedWithWorkspace(deploymentSandboxDeletes, pending.sessions, pending.seeds);
    yield* discardedWithWorkspace(pending.devices);
    yield* schedulesForgotten(pending.schedules);
  },
);
