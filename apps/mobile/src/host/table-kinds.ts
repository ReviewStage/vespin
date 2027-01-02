import {
  CHAT_KEPT_READ,
  DEVICE_STORED,
  INBOX_KEPT_READ,
  TASK_KEPT_READ,
} from "@repo/host/device-stored";
import { SQLITE_MIGRATION_NAME, type SqliteMigrationName } from "@repo/host/storage-telemetry";
import { HELD_MARK, type StoredKind } from "@repo/sync";
import { ENTITY_KIND, type EntityKind } from "@repo/sync/store-contract";
import type { AccountTable } from "./account-schema.js";

export interface TableKind {
  readonly kind: EntityKind;
  readonly stored: StoredKind;
  readonly reads: readonly string[];
  readonly table: AccountTable;
  readonly columns: Readonly<Record<string, string>>;
}

export const CHAT_KINDS: readonly TableKind[] = [
  {
    kind: ENTITY_KIND.MESSAGE,
    stored: DEVICE_STORED.MESSAGE,
    reads: [CHAT_KEPT_READ.MESSAGES],
    table: "messages",
    columns: {
      id: "id",
      agent_id: "agentId",
      item_id: "itemId",
      chat_id: "chatId",
      thread_root: "threadRoot",
      item_agent_id: "item.agentId",
      top_level: "topLevel",
      seq: "seq",
      client_key: "clientKey",
      pinned_at: "pinnedAt",
    },
  },
  {
    kind: ENTITY_KIND.TURN,
    stored: DEVICE_STORED.TURN,
    reads: [CHAT_KEPT_READ.TURNS],
    table: "turns",
    columns: { id: "id", agent_id: "agentId", call: "call", seq: "seq" },
  },
  {
    kind: ENTITY_KIND.TRANSCRIPT_HEAD,
    stored: DEVICE_STORED.TRANSCRIPT_HEAD,
    reads: [CHAT_KEPT_READ.TRANSCRIPT_HEADS],
    table: "transcript_heads",
    columns: { id: "id" },
  },
  {
    kind: ENTITY_KIND.MANAGER_THREAD,
    stored: DEVICE_STORED.MANAGER_THREAD,
    reads: [CHAT_KEPT_READ.MANAGER_THREADS],
    table: "manager_threads",
    columns: { id: "id", agent_id: "agentId", latest_seq: "latestSeq" },
  },
];

export const INBOX_THREADS: TableKind = {
  kind: ENTITY_KIND.INBOX_THREAD,
  stored: DEVICE_STORED.INBOX_THREAD,
  reads: [INBOX_KEPT_READ],
  table: "inbox_threads",
  columns: {
    id: "id",
    agent_id: "agentId",
    task_id: "taskId",
    status: "status",
    unread: "unread",
    remind_at: "remindAt",
    updated_at: "updatedAt",
  },
};

export const INBOX_MESSAGES: TableKind = {
  kind: ENTITY_KIND.INBOX_MESSAGE,
  stored: DEVICE_STORED.INBOX_MESSAGE,
  reads: [],
  table: "inbox_messages",
  columns: { id: "id", thread_id: "threadId", created_at: "createdAt" },
};

interface CarriedKind extends TableKind {
  readonly mark: SqliteMigrationName;
}

export const TASK_KINDS: readonly CarriedKind[] = [
  {
    kind: ENTITY_KIND.PLAN,
    stored: DEVICE_STORED.PLAN,
    reads: [TASK_KEPT_READ.PLANS, TASK_KEPT_READ.COLD_PLANS, HELD_MARK],
    table: "tasks",
    mark: SQLITE_MIGRATION_NAME.TASKS_CARRIED,
    columns: {
      id: "id",
      workspace_id: "workspaceId",
      parent_task_id: "parentTaskId",
      number: "number",
      status: "status",
      pinned_at: "pinnedAt",
      created_at: "createdAt",
      updated_at: "updatedAt",
      owner_id: "ownerId",
      assignee_user_id: "assigneeId",
      origin_agent_id: "creatorAgentId",
      manager_agent_id: "managerAgentId",
      from_message_agent_id: "fromMessage.agentId",
    },
  },
  {
    kind: ENTITY_KIND.AGENT,
    stored: DEVICE_STORED.AGENT,
    reads: [TASK_KEPT_READ.AGENTS, TASK_KEPT_READ.COLD_AGENTS, HELD_MARK],
    table: "agents",
    mark: SQLITE_MIGRATION_NAME.AGENTS_CARRIED,
    columns: {
      id: "id",
      workspace_id: "workspaceId",
      task_id: "taskId",
      kind: "kind",
      archived_at: "archivedAt",
      created_at: "createdAt",
      started_by_user_id: "starterId",
      started_by_agent_id: "startedByAgentId",
      from_message_agent_id: "fromMessage.agentId",
    },
  },
  {
    kind: ENTITY_KIND.TASK_RECORD,
    stored: DEVICE_STORED.TASK_RECORD,
    reads: [],
    table: "task_records",
    mark: SQLITE_MIGRATION_NAME.TASK_RECORDS_CARRIED,
    columns: { id: "id" },
  },
  {
    kind: ENTITY_KIND.COMMENT_THREAD,
    stored: DEVICE_STORED.COMMENT_THREAD,
    reads: [],
    table: "comment_threads",
    mark: SQLITE_MIGRATION_NAME.COMMENT_THREADS_CARRIED,
    columns: { id: "id", task_id: "taskId", page_id: "page.id", created_at: "createdAt" },
  },
  {
    kind: ENTITY_KIND.PAGE,
    stored: DEVICE_STORED.PAGE,
    reads: [],
    table: "pages",
    mark: SQLITE_MIGRATION_NAME.PAGES_CARRIED,
    columns: { id: "id", task_id: "taskId", agent_id: "agentId", at: "at" },
  },
  {
    kind: ENTITY_KIND.REVISION,
    stored: DEVICE_STORED.REVISION,
    reads: [TASK_KEPT_READ.REVISIONS],
    table: "revisions",
    mark: SQLITE_MIGRATION_NAME.REVISIONS_CARRIED,
    columns: { id: "id" },
  },
];
