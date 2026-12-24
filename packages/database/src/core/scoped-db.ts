import { AGENT_KIND } from "@repo/features/agent-wire";
import { Viewer } from "@repo/wire";
import { and, eq, exists, isNull, or, type SQL } from "drizzle-orm";
import type { PgUpdateSetSource, SelectedFields } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { agentTable } from "../schemas/agent.js";
import { organization } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { deviceAgentRequest } from "../schemas/device-agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { conversations, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { taskSection } from "../schemas/task-section.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { Database, type DatabaseClient, queryBuilder } from "./query.js";
import {
  agentScope,
  automationScope,
  deviceRequestScope,
  itemScope,
  pageScope,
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
        .where(and(agentScope(viewer), agentTaskReached(viewer), where)),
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

function scopedWrites(db: DatabaseClient, viewer: Viewer) {
  return {
    updateDeviceRequests: (set: PgUpdateSetSource<typeof deviceAgentRequest>, where?: SQL) =>
      db
        .update(deviceAgentRequest)
        .set(set)
        .where(and(deviceRequestScope(viewer), where)),
    updateTasks: (set: PgUpdateSetSource<typeof task>, where?: SQL) =>
      db
        .update(task)
        .set(set)
        .where(and(taskScope(viewer), where)),
    deleteTasks: (where: SQL) => db.delete(task).where(and(taskScope(viewer), where)),
  };
}

export type ScopedDatabase = ReturnType<typeof scopedReads> &
  ReturnType<typeof scopedCollectionReads> &
  ReturnType<typeof scopedWrites>;

export interface MemberDatabase extends ScopedDatabase {
  readonly userId: string;
}

export type SystemDatabase = DatabaseClient & { readonly job: string };

function unscopedFor(db: DatabaseClient, job: string): SystemDatabase {
  const handle: DatabaseClient = Object.create(Object.getPrototypeOf(db));

  return Object.assign(handle, db, { job });
}

export function scopedDb(db: DatabaseClient) {
  const scoped = (viewer: Viewer): ScopedDatabase => ({
    ...scopedReads(db, viewer),
    ...scopedCollectionReads(db, viewer),
    ...scopedWrites(db, viewer),
  });

  return {
    for: scoped,
    forMember: (userId: string): MemberDatabase => ({
      ...scoped(Viewer.cases.Member.make({ userId })),
      userId,
    }),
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

export function scopedQueries(viewer: Viewer) {
  return {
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

export function memberQueries(userId: string): ScopedQueries {
  return scopedQueries(Viewer.cases.Member.make({ userId }));
}

export type ScopedQueries = ReturnType<typeof scopedQueries>;
