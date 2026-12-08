import {
  type InboxItem,
  type InboxMessage,
  inboxMessageSchema,
  inboxThreadOrder,
} from "@repo/features/inbox-wire";
import type { RowKind } from "@repo/sync";
import { readByField } from "@repo/sync";
import { Schema } from "effect";

const threadMessageSchema = Schema.Struct({
  ...inboxMessageSchema.fields,
  threadId: Schema.String,
});

export type ThreadMessage = typeof threadMessageSchema.Type;

export const INBOX_KEPT_VERSION = 1;

type NoChange = never;

const messagesOf = new WeakMap<ThreadMessage, InboxMessage>();

export function threadMessagesOf(item: InboxItem): readonly ThreadMessage[] {
  return (item.thread ?? []).map((message) => ({ ...message, threadId: item.id }));
}

function messageOf(row: ThreadMessage): InboxMessage {
  const read = messagesOf.get(row);

  if (read !== undefined) return read;
  const { threadId: _thread, ...message } = row;
  messagesOf.set(row, message);

  return message;
}

export function threadOfRows(rows: readonly ThreadMessage[]): readonly InboxMessage[] {
  return [...rows].sort(inboxThreadOrder).map(messageOf);
}

export const INBOX_MESSAGE: RowKind<ThreadMessage, NoChange> = {
  key: (message) => message.id,
  stored: { name: "inboxMessage", version: INBOX_KEPT_VERSION },
  byKeys: readByField<ThreadMessage>("id"),
  indexed: [{ field: (message) => message.threadId }],
  drawn: () => undefined,
};
