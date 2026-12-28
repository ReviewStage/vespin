import type { DatabaseServices } from "@repo/database/core/query";
import {
  type MemberDatabase,
  memberDb,
  type WorkspaceDatabase,
} from "@repo/database/core/scoped-db";
import { listAgentsOfLeaver } from "@repo/database/models/agent-store";
import {
  handOverWorkspace,
  removeWorkspaceMember,
  setWorkspaceMemberRole,
} from "@repo/database/models/organization-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { AGENT_ARCHIVER, AGENT_KIND } from "@repo/features/agent-wire";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import { managesAs, removesMember } from "@repo/features/workspace-role";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { failureKind } from "@repo/runtime/effect";
import { Effect, Option } from "effect";
import { archivedAgent } from "../agents/agent-change.js";
import { everyTurnStoppedByStarter } from "../agents/coder-host/stop.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { heirTold, ownedManagersLeaving } from "../agents/manager-members.js";
import { deploymentSandboxDeletes } from "../agents/session-sandboxes.js";
import { leaverAutomationsPaused } from "../automations/automation-cadence.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  SERVER_WORKSPACE_MEMBER_ACTION,
  type ServerWorkspaceMemberAction,
} from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { revokeIntegrationGrant } from "../integrations/integration-connect.js";
import {
  purgeConnectionResults,
  RESULTS_PURGED_ON,
} from "../integrations/integration-result-purge.js";
import {
  type IntegrationConnectionRow,
  readIntegrationConnections,
} from "../integrations/integration-store.js";
import { workspaceAs } from "./workspace-access.js";
import { listMembers } from "./workspace-members.js";

const STOPPER = storeWriter({ tools: CODER_TOOL_SET });

const LEAVER_MANAGER_ARCHIVE_REASON = "Its starter left the workspace.";

const otherMemberRole = Effect.fn("web/workspaceOtherMember")(function* (
  userId: string,
  workspaceId: string,
  otherId: string,
) {
  if (otherId === userId) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  const other = yield* hostedStoreOrUnavailable(workspaceOf(otherId, workspaceId));

  if (Option.isNone(other)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return other.value.role;
});

const membersNow = (
  workspaceId: string,
): Effect.Effect<
  { members: Effect.Success<ReturnType<typeof listMembers>> },
  HostedRefusal,
  DatabaseServices
> => Effect.map(hostedStoreOrUnavailable(listMembers(workspaceId)), (members) => ({ members }));

const leaverAgentsStopped = Effect.fn("web/leaverAgentsStopped")(function* (
  workspaceId: string,
  leaverId: string,
) {
  const agents = yield* hostedStoreOrUnavailable(listAgentsOfLeaver(workspaceId, leaverId));
  yield* everyTurnStoppedByStarter(STOPPER, agents);
});

export const leaverManagersArchived = Effect.fn("web/leaverManagersArchived")(function* (
  workspaceId: string,
  leaverId: string,
) {
  const agents = yield* hostedStoreOrUnavailable(listAgentsOfLeaver(workspaceId, leaverId));
  yield* Effect.forEach(
    agents.filter(
      (agent) => agent.kind === AGENT_KIND.MANAGER && !isChiefOfStaff(agent) && !agent.isPrivate,
    ),
    (manager) =>
      Effect.flatMap(memberDb(leaverId), (db) =>
        archivedAgent(deploymentSandboxDeletes, STOPPER, db, manager, true, {
          by: AGENT_ARCHIVER.APP,
          userId: leaverId,
          reason: LEAVER_MANAGER_ARCHIVE_REASON,
        }),
      ).pipe(
        Effect.catch((refusal) =>
          Effect.logWarning(`a removed member's Manager was not archived: ${refusal.error}`),
        ),
      ),
    { discard: true },
  );
});

const leaverSettled = (workspaceId: string, leaverId: string) =>
  leaverAutomationsPaused(workspaceId, leaverId).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(
        `a removed member's automations were not turned off: ${failureKind(failure)}`,
      ),
    ),
  );

const leaverGrants = (workspaceId: string, leaverId: string) =>
  hostedStoreOrUnavailable(
    readIntegrationConnections({ organizationId: workspaceId, userId: leaverId }),
  );

export const endedGrantResultsPurged = (grants: readonly IntegrationConnectionRow[]) =>
  Effect.forEach(
    grants,
    (grant) =>
      purgeConnectionResults(grant, grant.connectionName, RESULTS_PURGED_ON.ACCESS_ENDED).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `an ended grant's integration results were not deleted: ${failureKind(failure)}`,
          ),
        ),
      ),
    { discard: true },
  );

const memberDeparted = Effect.fn("web/memberDeparted")(function* (
  db: WorkspaceDatabase,
  leaverId: string,
) {
  const { id: workspaceId } = db.workspace;
  yield* leaverAgentsStopped(workspaceId, leaverId);
  yield* leaverManagersArchived(workspaceId, leaverId);
  yield* ownedManagersLeaving(workspaceId, leaverId);
  const grants = yield* leaverGrants(workspaceId, leaverId);
  yield* endedGrantResultsPurged(grants);
  const departures = yield* hostedStoreOrUnavailable(removeWorkspaceMember(db, leaverId));
  yield* Effect.forEach(grants, revokeIntegrationGrant, { discard: true });
  yield* Effect.forEach(departures, (departure) => heirTold(leaverId, departure), {
    discard: true,
  });
  yield* leaverSettled(workspaceId, leaverId);
});

export function memberChanged(
  userId: string,
  workspaceId: string,
  action: ServerWorkspaceMemberAction,
) {
  return recordServerEvent(
    SERVER_EVENT.WORKSPACE_MEMBER_CHANGE,
    { userId, workspaceId },
    { action },
  );
}

export const workspaceMemberRemove = Effect.fn("web/workspaceMemberRemove")(function* (
  db: MemberDatabase,
  workspaceId: string,
  removed: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const { workspace } = scoped;
  const role = yield* otherMemberRole(db.userId, workspace.id, removed);

  if (!removesMember(workspace.role, role)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* memberDeparted(scoped, removed);
  yield* memberChanged(db.userId, workspace.id, SERVER_WORKSPACE_MEMBER_ACTION.REMOVE);

  return yield* membersNow(workspace.id);
});

export const workspaceMemberRoleChange = Effect.fn("web/workspaceMemberRoleChange")(function* (
  db: MemberDatabase,
  workspaceId: string,
  changed: string,
  role: WorkspaceRole,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.OWNER);
  const { workspace } = scoped;
  const current = yield* otherMemberRole(db.userId, workspace.id, changed);

  if (current === WORKSPACE_ROLE.OWNER) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* hostedStoreOrUnavailable(setWorkspaceMemberRole(scoped, changed, role));
  yield* memberChanged(db.userId, workspace.id, SERVER_WORKSPACE_MEMBER_ACTION.ROLE_CHANGE);

  return yield* membersNow(workspace.id);
});

export const workspaceTransfer = Effect.fn("web/workspaceTransfer")(function* (
  db: MemberDatabase,
  workspaceId: string,
  heir: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.OWNER);
  const { workspace } = scoped;

  if (workspace.personal === true) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  const role = yield* otherMemberRole(db.userId, workspace.id, heir);

  if (!managesAs(role)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  yield* hostedStoreOrUnavailable(handOverWorkspace(scoped, heir));
  yield* memberChanged(db.userId, workspace.id, SERVER_WORKSPACE_MEMBER_ACTION.TRANSFER);

  return yield* membersNow(workspace.id);
});

export const workspaceLeave = Effect.fn("web/workspaceLeave")(function* (
  db: MemberDatabase,
  workspaceId: string,
) {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const { workspace } = scoped;

  if (workspace.role === WORKSPACE_ROLE.OWNER) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  yield* memberDeparted(scoped, db.userId);
  yield* memberChanged(db.userId, workspace.id, SERVER_WORKSPACE_MEMBER_ACTION.LEAVE);

  return { workspaceId: workspace.id };
});
