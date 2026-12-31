import { deleteWorkspaceViewChoices } from "@repo/database/models/account-view-choices";
import { sessionSandboxesOf } from "@repo/database/models/agent-session-sandboxes";
import { attachmentBlobPurgeNudged } from "@repo/database/models/attachment-blob-tombstones";
import { workspaceScheduledAutomations } from "@repo/database/models/automation-store";
import {
  commentThreadIdsWhere,
  forgetDeletedCommentThreads,
  threadsInWorkspace,
} from "@repo/database/models/comment-thread-delete";
import { deleteConversations } from "@repo/database/models/conversation-delete";
import {
  deleteFollowersOfTargets,
  type FollowedTarget,
  findFollowedInWorkspace,
} from "@repo/database/models/follower-rows";
import {
  deleteReadStateOfGoneInboxItems,
  inboxItemIdsWhere,
} from "@repo/database/models/inbox-item-delete";
import {
  deleteReadStateForAgents,
  deleteReadStateForTargets,
} from "@repo/database/models/read-state";
import { workspaceDriveRepositories } from "@repo/database/models/workspace-drive-repositories";
import { deleteScriptRuns } from "@repo/database/models/workspace-sandbox-script-run-store";
import { workspaceSeedsIn } from "@repo/database/models/workspace-seeds";
import {
  workspaceAgentConversations,
  workspaceTaskIds,
} from "@repo/database/models/workspace-store";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { inboxItem } from "@repo/database/schemas/inbox";
import { SandboxRegistry } from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { nameBeforeRecorded } from "../agents/agent-sandbox-open.js";
import { discardedWithWorkspace } from "../agents/device-discard.js";
import { ownDriveOf, workspaceDrivesOf } from "../agents/drive-era.js";
import {
  deletedWithWorkspace,
  deploymentSandboxDeletes,
  type SessionSandbox,
  type WorkspaceDrivesLeft,
  type WorkspaceSeedLeft,
} from "../agents/session-sandboxes.js";
import { schedulesForgotten } from "../automations/automation-cadence.js";

export interface WorkspaceDeletionPending {
  readonly organizationId: string;
  readonly agentIds: readonly string[];
  readonly conversationIds: readonly string[];
  readonly followed: readonly FollowedTarget[];
  readonly taskIds: readonly string[];
  readonly commentThreadIds: readonly string[];
  readonly inboxItemIds: readonly string[];
  readonly sessions: readonly SessionSandbox[];
  readonly seeds: readonly WorkspaceSeedLeft[];
  readonly drives: WorkspaceDrivesLeft;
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
    const followed = yield* findFollowedInWorkspace(organizationId);
    const taskIds = yield* workspaceTaskIds(organizationId);
    const schedules = yield* workspaceScheduledAutomations(organizationId);
    const { namespace } = yield* SandboxRegistry;
    const seeds = yield* workspaceSeedsIn(organizationId, namespace);

    const sessionIds = agents.flatMap((agent) =>
      agent.sessionId === null || agent.deviceId !== null ? [] : [agent.sessionId],
    );

    const sessions = (yield* sessionSandboxesOf(sessionIds)).flatMap((stored) =>
      stored.namespace === namespace
        ? [
            {
              sessionId: stored.sessionId,
              provider: stored.provider,
              instanceId: stored.instanceId,
            },
          ]
        : [],
    );

    const repositories = [
      ...agents.flatMap((agent) => (agent.repository === null ? [] : [agent.repository])),
      ...(yield* workspaceDriveRepositories(organizationId, {
        provider: SANDBOX_PROVIDER.VERCEL,
        namespace,
      })),
    ];

    const ownDrives = [
      ...sessions.flatMap((session) =>
        session.provider === SANDBOX_PROVIDER.VERCEL && session.instanceId !== undefined
          ? [ownDriveOf(session.instanceId)]
          : [],
      ),
      ...sessionIds.map((sessionId) => ownDriveOf(`${namespace}${nameBeforeRecorded(sessionId)}`)),
    ];

    return {
      organizationId,
      agentIds: agents.map((agent) => agent.agentId),
      conversationIds: agents.map((agent) => agent.conversationId),
      followed,
      taskIds,
      commentThreadIds: yield* commentThreadIdsWhere(threadsInWorkspace({ id: organizationId })),
      inboxItemIds: yield* inboxItemIdsWhere(eq(inboxItem.organizationId, organizationId)),
      sessions,
      seeds: seeds.map(({ provider, snapshotId }) => ({ provider, snapshotId })),
      drives: {
        provider: SANDBOX_PROVIDER.VERCEL,
        names: [
          ...new Set([...workspaceDrivesOf(namespace, organizationId, repositories), ...ownDrives]),
        ],
      },
      devices: agents.flatMap(({ userId, agentId, deviceId }) =>
        deviceId === null || userId === null ? [] : [{ userId, agentId, deviceId }],
      ),
      schedules,
    } satisfies WorkspaceDeletionPending;
  },
);

export const afterWorkspaceDeletion = /* @__PURE__ */ Effect.fn("web/afterWorkspaceDeletion")(
  function* (pending: WorkspaceDeletionPending) {
    yield* deleteWorkspaceViewChoices(pending.organizationId).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its view choices standing", failure),
      ),
    );
    yield* deleteConversations(pending.conversationIds).pipe(
      Effect.catch((failure) =>
        Effect.logError(
          "The workspace's deletion left its agents' conversations standing",
          failure,
        ),
      ),
    );
    yield* deleteFollowersOfTargets(pending.followed).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its followers standing", failure),
      ),
    );
    yield* deleteReadStateForTargets(READ_STATE_TARGET.TASK, pending.taskIds).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its tasks' read marks standing", failure),
      ),
    );
    yield* deleteReadStateForAgents(pending.agentIds).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its agents' read marks standing", failure),
      ),
    );
    yield* deleteReadStateOfGoneInboxItems(pending.inboxItemIds).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its Inbox items' read marks", failure),
      ),
    );
    yield* forgetDeletedCommentThreads(pending.commentThreadIds).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its comments' read marks standing", failure),
      ),
    );
    yield* deleteScriptRuns(pending).pipe(
      Effect.catch((failure) =>
        Effect.logError("The workspace's deletion left its script runs standing", failure),
      ),
    );
    yield* attachmentBlobPurgeNudged;
    yield* deletedWithWorkspace(
      deploymentSandboxDeletes,
      pending.sessions,
      pending.seeds,
      pending.drives,
    );
    yield* discardedWithWorkspace(pending.devices);
    yield* schedulesForgotten(pending.schedules);
  },
);
