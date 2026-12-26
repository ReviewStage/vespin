import type { ManagerChatSending } from "@repo/features/agent-view";
import { agentAttachmentTypeOf, type MessageAttachment } from "@repo/features/agent-wire";
import {
  addressedToOf,
  type InboxAskStanding,
  type InboxItem,
  type InboxMessage,
  inboxFileOfRow,
  inboxThreadOrder,
  standingAsk,
} from "@repo/features/inbox-wire";
import { chatMessageOfRow } from "@repo/features/messages-live";
import type { AppManagerChat, AppManagerChatThread } from "./app-state.js";
import { type POOL_KIND, type PoolKindRows, UNSEQUENCED } from "./pool-rows.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

const BASE64_MARK = ";base64,";

export function sentAttachments(row: PooledMessage): readonly MessageAttachment[] | undefined {
  const uploads = (row.uploads ?? []).values();

  const files = row.attachments.flatMap((file): MessageAttachment[] => {
    if (!("url" in file)) return [];
    const at = file.url.indexOf(BASE64_MARK);

    if (at >= 0) {
      return [
        {
          name: file.name,
          mediaType: agentAttachmentTypeOf(file.mediaType),
          data: file.url.slice(at + BASE64_MARK.length),
        },
      ];
    }

    if (file.url !== "") return [];
    const uploaded = uploads.next();

    return uploaded.done === true ? [] : [uploaded.value];
  });

  return files.length === 0 ? undefined : files;
}

function sendingOf(row: PooledMessage): ManagerChatSending {
  const attachments = sentAttachments(row);

  return {
    clientKey: row.clientKey ?? row.id,
    text: row.text,
    sentAt: row.createdAt,
    ...(attachments === undefined ? undefined : { attachments }),
    ...(row.threadRoot === null ? undefined : { threadRoot: row.threadRoot }),
    ...(row.userId === null ? undefined : { sentBy: row.userId }),
    ...(row.refused === undefined || !("failure" in row.refused)
      ? undefined
      : { refused: row.refused }),
  };
}

export function inboxMessageOfRow(row: PooledMessage, standing: InboxAskStanding): InboxMessage {
  const files = row.files.map(inboxFileOfRow);

  return {
    id: row.id,
    author: row.author,
    ...(row.userId === null || row.name === null
      ? undefined
      : { member: { userId: row.userId, name: row.name } }),
    text: row.itemText ?? row.text,
    ...(files.length === 0 ? undefined : { files }),
    ...(row.ask === null ? undefined : { ask: standingAsk(row.ask, row.id, standing) }),
    ...(row.answers === null ? undefined : { answers: row.answers }),
    ...addressedToOf(row),
    ...(row.clientKey === null ? undefined : { clientKey: row.clientKey }),
    createdAt: row.createdAt,
  };
}

function askedItemOf(agentId: string, rows: readonly PooledMessage[]): InboxItem | undefined {
  const asking = rows
    .filter((row) => row.item != null)
    .reduce<PooledMessage | undefined>(
      (newest, row) =>
        newest?.item == null || (row.item?.revision ?? 0) > newest.item.revision ? row : newest,
      undefined,
    );

  const item = asking?.item;

  if (asking === undefined || item == null) return undefined;

  const standing = {
    status: item.status,
    openAskMessageId: asking.id,
    closedReason: item.closedReason,
  };

  const thread = rows
    .filter((row) => row.seq !== UNSEQUENCED)
    .toSorted(inboxThreadOrder)
    .map((row) => inboxMessageOfRow(row, standing));

  return {
    id: item.id,
    agentId,
    key: item.key,
    revision: item.revision,
    version: item.revision,
    title: item.title,
    needsReply: false,
    status: item.status,
    postedAt: thread[0]?.createdAt ?? item.updatedAt,
    updatedAt: item.updatedAt,
    ...(item.waitsOn === undefined ? undefined : { waitsOn: item.waitsOn }),
    ...(item.closedReason === null ? undefined : { closedReason: item.closedReason }),
    ...(item.closedBy === null ? undefined : { closedBy: item.closedBy }),
    ...(item.settledAt === null ? undefined : { settledAt: item.settledAt }),
    thread,
  };
}

function askedItemsOf(rows: readonly PooledMessage[]): readonly InboxItem[] | undefined {
  const agentId = rows.find((row) => row.agentId !== null)?.agentId;
  const byItem = new Map<string, PooledMessage[]>();

  for (const row of rows) {
    if (row.itemId === null) continue;
    byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
  }

  if (agentId == null || byItem.size === 0) return undefined;

  return [...byItem.values()].flatMap((asked) => askedItemOf(agentId, asked) ?? []);
}

export function sendingOfRows(rows: readonly PooledMessage[]): readonly ManagerChatSending[] {
  return rows
    .filter((row) => row.agentId !== null && row.seq === UNSEQUENCED)
    .toSorted((one, other) => one.createdAt - other.createdAt)
    .map(sendingOf);
}

export function chatOfRows(rows: readonly PooledMessage[], more: boolean): AppManagerChat {
  const asks = askedItemsOf(rows);

  const kept = rows
    .filter((row) => row.agentId !== null)
    .filter((row) => row.seq !== UNSEQUENCED)
    .toSorted((one, other) => other.seq - one.seq);

  const oldest = kept.at(-1);

  return {
    messages: kept.map(chatMessageOfRow),
    sending: sendingOfRows(rows),
    ...(more && oldest !== undefined ? { before: oldest.seq } : undefined),
    ...(asks === undefined ? undefined : { asks }),
  };
}

export function threadReadOf(chat: AppManagerChat, root: string): AppManagerChatThread {
  const { messages, before, asks } = chat;
  const held = messages.find((message) => message.id === root);
  const replies = messages.filter((message) => message.id !== root);
  const oldest = replies.at(-1)?.seq ?? held?.seq;

  return {
    messages: replies,
    ...(before === undefined || oldest === undefined ? undefined : { before: oldest }),
    ...(held === undefined ? undefined : { root: held }),
    ...(asks === undefined ? undefined : { asks }),
  };
}
