import { CHAT_KEPT_READ, DEVICE_STORED, INBOX_KEPT_READ } from "@repo/host/device-stored";
import type { StoredKind } from "@repo/sync";
import { ENTITY_KIND } from "@repo/sync/store-contract";
import type { AccountTable } from "./account-schema.js";

type KeptEntity =
  | typeof ENTITY_KIND.MESSAGE
  | typeof ENTITY_KIND.TURN
  | typeof ENTITY_KIND.TRANSCRIPT_HEAD
  | typeof ENTITY_KIND.MANAGER_THREAD
  | typeof ENTITY_KIND.INBOX_THREAD
  | typeof ENTITY_KIND.INBOX_MESSAGE;

export interface TableKind {
  readonly kind: KeptEntity;
  readonly stored: StoredKind;
  readonly read: string | undefined;
  readonly table: AccountTable;
  readonly columns: Readonly<Record<string, string>>;
}

export const CHAT_KINDS: readonly TableKind[] = [
  {
    kind: ENTITY_KIND.MESSAGE,
    stored: DEVICE_STORED.MESSAGE,
    read: CHAT_KEPT_READ.MESSAGES,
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
    read: CHAT_KEPT_READ.TURNS,
    table: "turns",
    columns: { id: "id", agent_id: "agentId", call: "call", seq: "seq" },
  },
  {
    kind: ENTITY_KIND.TRANSCRIPT_HEAD,
    stored: DEVICE_STORED.TRANSCRIPT_HEAD,
    read: CHAT_KEPT_READ.TRANSCRIPT_HEADS,
    table: "transcript_heads",
    columns: { id: "id" },
  },
  {
    kind: ENTITY_KIND.MANAGER_THREAD,
    stored: DEVICE_STORED.MANAGER_THREAD,
    read: CHAT_KEPT_READ.MANAGER_THREADS,
    table: "manager_threads",
    columns: { id: "id", agent_id: "agentId", latest_seq: "latestSeq" },
  },
];

export const INBOX_THREADS: TableKind = {
  kind: ENTITY_KIND.INBOX_THREAD,
  stored: DEVICE_STORED.INBOX_THREAD,
  read: INBOX_KEPT_READ,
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
  read: undefined,
  table: "inbox_messages",
  columns: { id: "id", thread_id: "threadId", created_at: "createdAt" },
};
