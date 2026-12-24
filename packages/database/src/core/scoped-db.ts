import { AGENT_KIND } from "@repo/features/agent-wire";
import { Viewer } from "@repo/wire";
import { and, eq, exists, isNull, or, type SQL } from "drizzle-orm";
import type { PgUpdateSetSource, SelectedFields } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { formerOf } from "../models/former-members.js";
import { SERVED_EXPERIMENT_ROWS } from "../models/workspace-experiment-store.js";
import { agentTable } from "../schemas/agent.js";
import { invitation, member, organization, user } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { composerDraft } from "../schemas/composer-draft.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { deviceAgentRequest } from "../schemas/device-agent.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { installedSkill } from "../schemas/installed-skill.js";
import { laterItem } from "../schemas/later-item.js";
import { memory } from "../schemas/memory.js";
import { conversations, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { workspaceEnvironmentVariable } from "../schemas/workspace-environment-variable.js";
import { Database, type DatabaseClient, queryBuilder } from "./query.js";
import {
  agentScope,
  automationScope,
  deviceRequestScope,
  itemScope,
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
    Agent: throughItsTask,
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
        .where(and(agentScope(viewer), where)),
    selectInboxItems: <F extends SelectedFields>(fields: F, where?: SQL) =>
      db
        .select(fields)
        .from(inboxItem)
        .where(and(itemScope(viewer), where)),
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

function scopedWrites(db: DatabaseClient, viewer: Viewer) {
  return {
    updateDeviceRequests: (set: PgUpdateSetSource<typeof deviceAgentRequest>, where?: SQL) =>
      db
        .update(deviceAgentRequest)
        .set(set)
        .where(and(deviceRequestScope(viewer), where)),
  };
}

export type ScopedDatabase = ReturnType<typeof scopedReads> & ReturnType<typeof scopedWrites>;

export type SystemDatabase = DatabaseClient & { readonly job: string };

function unscopedFor(db: DatabaseClient, job: string): SystemDatabase {
  const handle: DatabaseClient = Object.create(Object.getPrototypeOf(db));

  return Object.assign(handle, db, { job });
}

export function scopedDb(db: DatabaseClient) {
  return {
    for: (viewer: Viewer): ScopedDatabase => ({
      ...scopedReads(db, viewer),
      ...scopedWrites(db, viewer),
    }),
    forSystem: (job: string) => unscopedFor(db, job),
  };
}

export function runAsSystem(job: string) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | Database> =>
    Effect.flatMap(Database, (db) =>
      Effect.provideService(effect, Database, scopedDb(db).forSystem(job)),
    );
}

export function scopedQueries(viewer: Viewer) {
  return {
    selectAutomations: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(automation)
        .where(and(automationScope(viewer), where)),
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
    selectComposerDrafts: <F extends SelectedFields>(fields: F, where?: SQL) =>
      queryBuilder
        .select(fields)
        .from(composerDraft)
        .where(
          and(
            selfScope(viewer, composerDraft.userId),
            workspaceScope(viewer, composerDraft.organizationId),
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

export type ScopedQueries = ReturnType<typeof scopedQueries>;
