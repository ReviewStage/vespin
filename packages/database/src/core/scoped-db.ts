import { AGENT_KIND } from "@repo/features/agent-wire";
import { AUTOMATION_SCOPE } from "@repo/features/automation-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_ROLE, type Workspace, type WorkspaceRole } from "@repo/features/workspace-wire";
import { Viewer } from "@repo/wire";
import {
  and,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { PgUpdateSetSource, SelectedFields } from "drizzle-orm/pg-core";
import { Data, Effect, Option } from "effect";
import { SERVED_EXPERIMENT_ROWS } from "../models/workspace-experiment-store.js";
import { workspaceOf } from "../models/workspace-store.js";
import { agentTable } from "../schemas/agent.js";
import { agentBrowserTab } from "../schemas/agent-browser-tab.js";
import { agentFollower } from "../schemas/agent-follower.js";
import { invitation, member, organization, user } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { COMMAND_FAMILY, type CommandFamily, commandTable } from "../schemas/command.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { device } from "../schemas/device.js";
import { deviceAgentLine, deviceAgentRequest, sandboxRequest } from "../schemas/device-agent.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { hostSandboxTable } from "../schemas/host-sandbox.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { installedSkill } from "../schemas/installed-skill.js";
import { integrationInstallation } from "../schemas/integration-installation.js";
import { laterItem } from "../schemas/later-item.js";
import { machineCommand } from "../schemas/machine-command.js";
import { machineCommandAsk } from "../schemas/machine-command-ask.js";
import { memory } from "../schemas/memory.js";
import { pullRequestChapters } from "../schemas/pull-request-chapters.js";
import { slackInstallation } from "../schemas/slack-installation.js";
import { conversations, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { taskSection } from "../schemas/task-section.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { workspaceEnvironmentVariable } from "../schemas/workspace-environment-variable.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "./query.js";
import {
  agentScope,
  automationScope,
  deviceScope,
  deviceWorkScope,
  itemScope,
  ownDeviceScope,
  pageReadScope,
  pageScope,
  repositoryScope,
  selfScope,
  taskScope,
  workspaceScope,
} from "./scope.js";

function throughTask(viewer: Viewer, on: SQL): SQL {
  return exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(on, taskScope(viewer))),
  );
}

function agentTaskReached(viewer: Viewer): SQL | undefined {
  const throughItsTask = () =>
    or(isNull(agentTable.taskId), throughTask(viewer, eq(task.id, agentTable.taskId)));

  const ownRow = () => undefined;

  return Viewer.match(viewer, {
    Member: throughItsTask,
    Agent: ({ agentId }) => or(eq(agentTable.id, agentId), throughItsTask()),
    Runner: ownRow,
    Device: ownRow,
    Webhook: throughItsTask,
    System: throughItsTask,
  });
}

function throughAgent(viewer: Viewer, ...on: readonly SQL[]): SQL {
  return exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(...on, agentScope(viewer), agentTaskReached(viewer))),
  );
}

function throughItem(viewer: Viewer, on: SQL): SQL {
  return exists(
    queryBuilder
      .select({ one: inboxItem.id })
      .from(inboxItem)
      .where(and(on, itemScope(viewer))),
  );
}

const SCOPED_THROUGH_PARENT = {
  browserTab: (viewer: Viewer) =>
    throughAgent(viewer, eq(agentTable.conversationId, agentBrowserTab.conversationId)),
  conversations: (viewer: Viewer) =>
    throughAgent(viewer, eq(agentTable.conversationId, conversations.id)),
  descriptionRevision: (viewer: Viewer) =>
    throughTask(viewer, eq(task.id, descriptionRevision.taskId)),
  inboxMessage: (viewer: Viewer) =>
    or(
      throughAgent(
        viewer,
        eq(agentTable.id, inboxMessage.agentId),
        eq(agentTable.kind, AGENT_KIND.MANAGER),
      ),
      throughItem(viewer, eq(inboxItem.id, inboxMessage.itemId)),
    ),
  turns: (viewer: Viewer) =>
    throughAgent(viewer, eq(agentTable.conversationId, turns.conversationId)),
  voiceCall: (viewer: Viewer) => throughAgent(viewer, eq(agentTable.id, voiceCallTable.agentId)),
} as const;

function scopedReads(db: DatabaseClient, viewer: Viewer) {
  return {
    selectWorkspaces: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(organization)
        .where(and(workspaceScope(viewer, organization.id), where)),
    selectTasks: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(task)
        .where(and(taskScope(viewer), where)),
    selectAgents: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(agentTable)
        .where(and(agentScope(viewer), agentTaskReached(viewer), where)),
    selectInboxItems: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(inboxItem)
        .where(and(itemScope(viewer), where)),
  };
}

function scopedParentReads(db: DatabaseClient, viewer: Viewer) {
  return {
    selectConversations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(conversations)
        .where(and(SCOPED_THROUGH_PARENT.conversations(viewer), where)),
    selectTurns: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(turns)
        .where(and(SCOPED_THROUGH_PARENT.turns(viewer), where)),
    selectInboxMessages: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(inboxMessage)
        .where(and(SCOPED_THROUGH_PARENT.inboxMessage(viewer), where)),
    selectDescriptionRevisions: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(descriptionRevision)
        .where(and(SCOPED_THROUGH_PARENT.descriptionRevision(viewer), where)),
    selectVoiceCalls: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(voiceCallTable)
        .where(and(SCOPED_THROUGH_PARENT.voiceCall(viewer), where)),
  };
}

function scopedDeviceReads(db: DatabaseClient, viewer: Viewer) {
  return {
    selectDevices: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(device)
        .where(and(deviceScope(viewer), where)),
    selectOwnDevices: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(device)
        .where(and(ownDeviceScope(viewer), where)),
    selectDeviceLines: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(deviceAgentLine)
        .where(and(deviceWorkScope(viewer, deviceAgentLine), where)),
    selectDeviceRequests: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(deviceAgentRequest)
        .where(and(deviceWorkScope(viewer, deviceAgentRequest), where)),
    selectSandboxRequests: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(sandboxRequest)
        .where(and(deviceWorkScope(viewer, sandboxRequest), where)),
    selectHostSandboxes: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(hostSandboxTable)
        .where(and(deviceWorkScope(viewer, hostSandboxTable), where)),
    selectMachineCommands: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(machineCommand)
        .where(and(selfScope(viewer, machineCommand.userId), where)),
    selectMachineAsks: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(machineCommandAsk)
        .where(and(selfScope(viewer, machineCommandAsk.userId), where)),
  };
}

function scopedCollectionReads(db: DatabaseClient, viewer: Viewer) {
  return {
    selectAutomations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(automation)
        .where(and(automationScope(viewer), where)),
    selectPages: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(taskPageVersion)
        .where(and(pageScope(viewer), where)),
    selectTaskSections: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(taskSection)
        .where(
          and(
            selfScope(viewer, taskSection.userId),
            workspaceScope(viewer, taskSection.organizationId),
            where,
          ),
        ),
  };
}

function claimable(
  family: CommandFamily,
  queue: typeof deviceAgentRequest | typeof sandboxRequest | typeof machineCommand,
  where: SQL | undefined,
): SQL {
  return inArray(
    queue.id,
    queryBuilder
      .select({ id: queue.id })
      .from(queue)
      .innerJoin(commandTable, eq(commandTable.id, queue.id))
      .where(
        and(
          where,
          isNull(queue.claimedAt),
          eq(commandTable.family, family),
          isNull(commandTable.claimedAt),
        ),
      )
      .for("update", { of: queue, skipLocked: true }),
  );
}

function scopedClaims(db: DatabaseClient, viewer: Viewer) {
  return {
    claimDeviceRequests: (claimedAt: Date, where?: SQL) => {
      const scoped = and(deviceWorkScope(viewer, deviceAgentRequest), where);

      return db
        .update(deviceAgentRequest)
        .set({ claimedAt })
        .where(and(scoped, claimable(COMMAND_FAMILY.AGENT_REQUEST, deviceAgentRequest, scoped)));
    },
    claimSandboxRequests: (claimedAt: Date, where?: SQL) => {
      const scoped = and(deviceWorkScope(viewer, sandboxRequest), where);

      return db
        .update(sandboxRequest)
        .set({ claimedAt })
        .where(and(scoped, claimable(COMMAND_FAMILY.SANDBOX_REQUEST, sandboxRequest, scoped)));
    },
    claimMachineCommands: (claimedAt: Date, where?: SQL) => {
      const scoped = and(selfScope(viewer, machineCommand.userId), where);

      return db
        .update(machineCommand)
        .set({ claimedAt })
        .where(and(scoped, claimable(COMMAND_FAMILY.MACHINE_COMMAND, machineCommand, scoped)));
    },
  };
}

function scopedWrites(db: DatabaseClient, viewer: Viewer) {
  return {
    updateOwnDevices: (set: PgUpdateSetSource<typeof device>, where?: SQL) =>
      db
        .update(device)
        .set(set)
        .where(and(ownDeviceScope(viewer), where)),
    updateDeviceLines: (set: PgUpdateSetSource<typeof deviceAgentLine>, where?: SQL) =>
      db
        .update(deviceAgentLine)
        .set(set)
        .where(and(deviceWorkScope(viewer, deviceAgentLine), where)),
    updateDeviceRequests: (set: PgUpdateSetSource<typeof deviceAgentRequest>, where?: SQL) =>
      db
        .update(deviceAgentRequest)
        .set(set)
        .where(and(deviceWorkScope(viewer, deviceAgentRequest), where)),
    updateSandboxRequests: (set: PgUpdateSetSource<typeof sandboxRequest>, where?: SQL) =>
      db
        .update(sandboxRequest)
        .set(set)
        .where(and(deviceWorkScope(viewer, sandboxRequest), where)),
    updateMachineCommands: (set: PgUpdateSetSource<typeof machineCommand>, where?: SQL) =>
      db
        .update(machineCommand)
        .set(set)
        .where(and(selfScope(viewer, machineCommand.userId), where)),
    updateMachineAsks: (set: PgUpdateSetSource<typeof machineCommandAsk>, where?: SQL) =>
      db
        .update(machineCommandAsk)
        .set(set)
        .where(and(selfScope(viewer, machineCommandAsk.userId), where)),
    deleteMachineAsks: (where: SQL) =>
      db.delete(machineCommandAsk).where(and(selfScope(viewer, machineCommandAsk.userId), where)),
    updateInboxItems: (set: PgUpdateSetSource<typeof inboxItem>, where?: SQL) =>
      db
        .update(inboxItem)
        .set(set)
        .where(and(itemScope(viewer), where)),
    updateTasks: (set: PgUpdateSetSource<typeof task>, where?: SQL) =>
      db
        .update(task)
        .set(set)
        .where(and(taskScope(viewer), where)),
    deleteTasks: (where: SQL) => db.delete(task).where(and(taskScope(viewer), where)),
    updateAgents: (set: PgUpdateSetSource<typeof agentTable>, where?: SQL) =>
      db
        .update(agentTable)
        .set(set)
        .where(and(agentScope(viewer), agentTaskReached(viewer), where)),
    deleteAgents: (where: SQL) =>
      db.delete(agentTable).where(and(agentScope(viewer), agentTaskReached(viewer), where)),
    updateBrowserTabs: (set: PgUpdateSetSource<typeof agentBrowserTab>, where?: SQL) =>
      db
        .update(agentBrowserTab)
        .set(set)
        .where(and(SCOPED_THROUGH_PARENT.browserTab(viewer), where)),
  };
}

function scopedRepositories(db: DatabaseClient, viewer: Viewer) {
  return {
    selectPullRequestChapters: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(pullRequestChapters)
        .where(and(repositoryScope(viewer, pullRequestChapters), where)),
    selectTokenRepositories: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(workspaceTokenRepository)
        .where(and(repositoryScope(viewer, workspaceTokenRepository), where)),
    updateWorkspaceRepositories: (
      set: PgUpdateSetSource<typeof workspaceRepository>,
      where?: SQL,
    ) =>
      db
        .update(workspaceRepository)
        .set(set)
        .where(and(repositoryScope(viewer, workspaceRepository), where)),
    deleteTokenRepositories: (where: SQL) =>
      db
        .delete(workspaceTokenRepository)
        .where(and(repositoryScope(viewer, workspaceTokenRepository), where)),
  };
}

function scopedInstallations(db: DatabaseClient, viewer: Viewer) {
  return {
    selectIntegrationInstallations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(integrationInstallation)
        .where(and(workspaceScope(viewer, integrationInstallation.organizationId), where)),
    selectSlackInstallations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(slackInstallation)
        .where(and(workspaceScope(viewer, slackInstallation.organizationId), where)),
    updateIntegrationInstallations: (
      set: PgUpdateSetSource<typeof integrationInstallation>,
      where?: SQL,
    ) =>
      db
        .update(integrationInstallation)
        .set(set)
        .where(and(workspaceScope(viewer, integrationInstallation.organizationId), where)),
    deleteSlackInstallations: (where: SQL) =>
      db
        .delete(slackInstallation)
        .where(and(workspaceScope(viewer, slackInstallation.organizationId), where)),
  };
}

function scopedKeeps(db: DatabaseClient, viewer: Viewer) {
  return {
    updateAutomations: (set: PgUpdateSetSource<typeof automation>, where?: SQL) =>
      db
        .update(automation)
        .set(set)
        .where(and(automationScope(viewer), where)),
    deleteAutomations: (where: SQL) =>
      db.delete(automation).where(and(automationScope(viewer), where)),
    selectMemories: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(memory)
        .where(and(workspaceScope(viewer, memory.organizationId), where)),
    updateMemories: (set: PgUpdateSetSource<typeof memory>, where?: SQL) =>
      db
        .update(memory)
        .set(set)
        .where(and(workspaceScope(viewer, memory.organizationId), where)),
    deleteMemories: (where: SQL | undefined) =>
      db.delete(memory).where(and(workspaceScope(viewer, memory.organizationId), where)),
    updateLaterItems: (set: PgUpdateSetSource<typeof laterItem>, where?: SQL) =>
      db
        .update(laterItem)
        .set(set)
        .where(and(selfScope(viewer, laterItem.userId), where)),
    deleteLaterItems: (where: SQL) =>
      db.delete(laterItem).where(and(selfScope(viewer, laterItem.userId), where)),
  };
}

export type ScopedDatabase = ReturnType<typeof scopedReads> &
  ReturnType<typeof scopedParentReads> &
  ReturnType<typeof scopedDeviceReads> &
  ReturnType<typeof scopedCollectionReads> &
  ReturnType<typeof scopedClaims> &
  ReturnType<typeof scopedWrites> &
  ReturnType<typeof scopedRepositories> &
  ReturnType<typeof scopedInstallations> &
  ReturnType<typeof scopedKeeps>;

export interface AccountDatabase extends ScopedDatabase {
  readonly userId: string;
  readonly deviceId?: string;
}

class WorkspaceUnreached extends Data.TaggedError("WorkspaceUnreached") {}

class WorkspaceRoleRequired extends Data.TaggedError("WorkspaceRoleRequired")<{
  readonly role: WorkspaceRole;
}> {}

type WorkspaceRefused = WorkspaceUnreached | WorkspaceRoleRequired;

interface NewestInboxItems {
  readonly at: SQL;
  readonly among: SQL;
}

const SORTED_AT = sql`${inboxItem}.sorted_at`;

const KEEPS_CHECKS_OUT_OF_SORT = sql`offset 0`;

function itemsSortedBeforeChecks(member: Viewer, { at, among }: NewestInboxItems): SQL {
  return sql`(select ${inboxItem}.*, ${at} as sorted_at from ${inboxItem} where ${workspaceScope(member, inboxItem.organizationId)} and ${among} order by sorted_at desc ${KEEPS_CHECKS_OUT_OF_SORT}) as ${inboxItem}`;
}

function memberReads(db: DatabaseClient, userId: string) {
  const member = Viewer.cases.Member.make({ userId });

  return {
    selectNewestInboxItems: <Key>(
      newest: NewestInboxItems,
      keyOf: (at: SQL) => SQL<Key>,
      where?: SQL,
    ) =>
      db
        .select({ key: keyOf(SORTED_AT) })
        .from(itemsSortedBeforeChecks(member, newest))
        .where(and(itemScope(member), where))
        .orderBy(desc(SORTED_AT)),
  };
}

export interface MemberDatabase extends AccountDatabase, ReturnType<typeof memberReads> {
  readonly deviceId?: never;
  readonly requireRole: <Role extends WorkspaceRole>(
    workspaceId: string,
    role: Role,
  ) => Effect.Effect<WorkspaceDatabase<Role>, WorkspaceRefused | StoreFailure, DatabaseServices>;
}

export interface DeviceDatabase extends AccountDatabase {
  readonly deviceId: string;
}

export interface WorkspaceDatabase<Role extends WorkspaceRole = WorkspaceRole>
  extends MemberDatabase {
  readonly workspace: Workspace;
  readonly requiredRole: Role;
}

export type OwnedWorkspaceDatabase = WorkspaceDatabase<typeof WORKSPACE_ROLE.OWNER>;

export type ManagedWorkspaceDatabase = WorkspaceDatabase<
  typeof WORKSPACE_ROLE.OWNER | typeof WORKSPACE_ROLE.ADMIN
>;

export type SystemDatabase = DatabaseClient & { readonly job: string };

function unscopedFor(db: DatabaseClient, job: string): SystemDatabase {
  const handle: DatabaseClient = Object.create(Object.getPrototypeOf(db));

  return Object.assign(handle, db, { job });
}

const HOLDS_ROLE = {
  [WORKSPACE_ROLE.MEMBER]: () => true,
  [WORKSPACE_ROLE.ADMIN]: managesWorkspace,
  [WORKSPACE_ROLE.OWNER]: (workspace) => workspace.role === WORKSPACE_ROLE.OWNER,
} as const satisfies Record<WorkspaceRole, (workspace: Workspace) => boolean>;

function memberDatabase(
  scoped: ScopedDatabase & ReturnType<typeof memberReads>,
  userId: string,
): MemberDatabase {
  const db: MemberDatabase = {
    ...scoped,
    userId,
    requireRole: (workspaceId, role) =>
      Effect.gen(function* () {
        const workspace = yield* workspaceOf(userId, workspaceId);

        if (Option.isNone(workspace)) return yield* new WorkspaceUnreached();

        if (!HOLDS_ROLE[role](workspace.value)) return yield* new WorkspaceRoleRequired({ role });

        return { ...db, workspace: workspace.value, requiredRole: role };
      }),
  };

  return db;
}

export function scopedDb(db: DatabaseClient) {
  const scoped = (viewer: Viewer): ScopedDatabase => ({
    ...scopedReads(db, viewer),
    ...scopedParentReads(db, viewer),
    ...scopedDeviceReads(db, viewer),
    ...scopedCollectionReads(db, viewer),
    ...scopedClaims(db, viewer),
    ...scopedWrites(db, viewer),
    ...scopedRepositories(db, viewer),
    ...scopedInstallations(db, viewer),
    ...scopedKeeps(db, viewer),
  });

  return {
    for: scoped,
    forMember: (userId: string): MemberDatabase =>
      memberDatabase(
        { ...scoped(Viewer.cases.Member.make({ userId })), ...memberReads(db, userId) },
        userId,
      ),
    forDevice: (caller: { readonly userId: string; readonly deviceId: string }): DeviceDatabase => {
      const { userId, deviceId } = caller;

      return { ...scoped(Viewer.cases.Device.make({ userId, deviceId })), userId, deviceId };
    },
    forSystem: (job: string) => unscopedFor(db, job),
  };
}

export function memberDb(userId: string): Effect.Effect<MemberDatabase, never, Database> {
  return Effect.map(Database, (db) => scopedDb(db).forMember(userId));
}

export function runAsSystem(job: string) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Database> =>
    Effect.flatMap(Database, (db) =>
      Effect.provideService(effect, Database, scopedDb(db).forSystem(job)),
    );
}

function formerOf(organizationId: string): SQL | undefined {
  const tasks = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(eq(task.organizationId, organizationId));

  return and(
    or(
      inArray(
        user.id,
        queryBuilder
          .select({ id: task.userId })
          .from(task)
          .where(eq(task.organizationId, organizationId)),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: task.assigneeId })
          .from(task)
          .where(and(eq(task.organizationId, organizationId), isNotNull(task.assigneeId))),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: agentTable.userId })
          .from(agentTable)
          .where(eq(agentTable.organizationId, organizationId)),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: automation.userId })
          .from(automation)
          .where(
            and(
              eq(automation.organizationId, organizationId),
              eq(automation.scope, AUTOMATION_SCOPE.WORKSPACE),
            ),
          ),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: descriptionRevision.userId })
          .from(descriptionRevision)
          .where(
            and(inArray(descriptionRevision.taskId, tasks), isNotNull(descriptionRevision.userId)),
          ),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: inboxItem.answeredBy })
          .from(inboxItem)
          .where(
            and(eq(inboxItem.organizationId, organizationId), isNotNull(inboxItem.answeredBy)),
          ),
      ),
    ),
    notInArray(
      user.id,
      queryBuilder
        .select({ id: member.userId })
        .from(member)
        .where(eq(member.organizationId, organizationId)),
    ),
  );
}

function workQueries(viewer: Viewer) {
  return {
    selectAgentFollowers: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(agentFollower)
        .where(and(throughAgent(viewer, eq(agentTable.id, agentFollower.agentId)), where)),
    selectBrowserTabs: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(agentBrowserTab)
        .where(
          and(
            throughAgent(viewer, eq(agentTable.conversationId, agentBrowserTab.conversationId)),
            where,
          ),
        ),
    selectNewestPages: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .selectDistinctOn([taskPageVersion.pageId], fields)
        .from(taskPageVersion)
        .where(and(pageReadScope(viewer), where)),
    selectAutomations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(automation)
        .where(and(automationScope(viewer), where)),
    selectTasks: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(task)
        .where(and(taskScope(viewer), where)),
    selectAgents: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(agentTable)
        .where(and(and(agentScope(viewer), agentTaskReached(viewer)), where)),
    selectDescriptionRevisions: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(descriptionRevision)
        .where(and(SCOPED_THROUGH_PARENT.descriptionRevision(viewer), where)),
  };
}

function workspaceQueries(viewer: Viewer) {
  return {
    selectMemberships: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(member)
        .where(and(selfScope(viewer, member.userId), where)),
    selectMembers: <F extends SelectedFields>(fields: F, organizationId: string, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(member)
        .where(
          and(
            eq(member.organizationId, organizationId),
            workspaceScope(viewer, organizationId),
            where,
          ),
        ),
    selectFormerMembers: <F extends SelectedFields>(
      fields: F,
      organizationId: string,
      where?: SQL,
    ) =>
      queryBuilder
        .select(fields)
        .from(user)
        .where(and(formerOf(organizationId), workspaceScope(viewer, organizationId), where)),
    selectInvitations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(invitation)
        .where(and(workspaceScope(viewer, invitation.organizationId), where)),
    selectGitHubInstallations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(githubInstallation)
        .where(and(workspaceScope(viewer, githubInstallation.organizationId), where)),
    selectWorkspaceExperiments: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(SERVED_EXPERIMENT_ROWS)
        .where(and(workspaceScope(viewer, SERVED_EXPERIMENT_ROWS.organizationId), where)),
    selectWorkspaceVariables: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(workspaceEnvironmentVariable)
        .where(and(workspaceScope(viewer, workspaceEnvironmentVariable.organizationId), where)),
    selectMemories: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(memory)
        .where(and(workspaceScope(viewer, memory.organizationId), where)),
    selectInstalledSkills: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(installedSkill)
        .where(
          and(
            or(
              selfScope(viewer, installedSkill.ownerUserId),
              workspaceScope(viewer, installedSkill.organizationId),
            ),
            where,
          ),
        ),
    selectLaterItems: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(laterItem)
        .where(and(selfScope(viewer, laterItem.userId), where)),
  };
}

export type ScopedQueries = ReturnType<typeof workQueries> & ReturnType<typeof workspaceQueries>;

export function scopedQueries(viewer: Viewer): ScopedQueries {
  return { ...workQueries(viewer), ...workspaceQueries(viewer) };
}

export function memberQueries(userId: string): ScopedQueries {
  return scopedQueries(Viewer.cases.Member.make({ userId }));
}
