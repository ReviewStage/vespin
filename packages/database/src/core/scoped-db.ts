import { AGENT_KIND } from "@repo/features/agent-wire";
import type { Viewer } from "@repo/wire";
import { and, eq, exists, isNull, or, type SQL } from "drizzle-orm";
import type { SelectedFields } from "drizzle-orm/pg-core";
import { agentTable } from "../schemas/agent.js";
import { organization } from "../schemas/auth.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { conversations } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { type DatabaseClient, queryBuilder } from "./query.js";
import { agentScope, itemScope, taskScope, workspaceScope } from "./scope.js";

function throughTask(viewer: Viewer, on: SQL): SQL {
  return exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(on, taskScope(viewer))),
  );
}

function throughAgent(viewer: Viewer, ...on: readonly SQL[]): SQL {
  return exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(
        and(
          ...on,
          agentScope(viewer),
          or(isNull(agentTable.taskId), throughTask(viewer, eq(task.id, agentTable.taskId))),
        ),
      ),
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
  voiceCall: (viewer: Viewer) => throughAgent(viewer, eq(agentTable.id, voiceCallTable.agentId)),
} as const;

function scopedTo(db: DatabaseClient, viewer: Viewer) {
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

export type ScopedDatabase = ReturnType<typeof scopedTo>;

export function scopedDb(db: DatabaseClient) {
  return { for: (viewer: Viewer) => scopedTo(db, viewer) };
}
