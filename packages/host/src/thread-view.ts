import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { isChatPinned } from "@repo/features/manager-chat-live";
import type { ManagerFace } from "@repo/features/manager-face";
import {
  MANAGER_THREAD_REPLIES_SHOWN,
  type ManagerThreadMessage,
  type ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { chatMessageOfRow } from "@repo/features/messages-live";
import { type POOL_KIND, type PoolKindRows, UNSEQUENCED } from "./pool-rows.js";

type DrawnThread = PoolKindRows[typeof POOL_KIND.MANAGER_THREAD];

type DrawnMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

function threadMessageOf(row: DrawnMessage, agentId: string): ManagerThreadMessage {
  return { ...chatMessageOfRow(row), agentId };
}

function sendingStill(reply: DrawnMessage): boolean {
  return (
    reply.seq === UNSEQUENCED && (reply.refused === undefined || !("failure" in reply.refused))
  );
}

function shownReply(reply: DrawnMessage): boolean {
  return reply.settlesAsk !== true && (reply.itemId === null || reply.answers === null);
}

function inThreadCount(reply: DrawnMessage): boolean {
  return !(reply.settlesAsk === true && reply.author === INBOX_MESSAGE_AUTHOR.MEMBER);
}

export function threadMissesReplies(rows: readonly DrawnMessage[], root: string): boolean {
  const count = rows.find((row) => row.chatId === root)?.thread?.count ?? 0;

  const held = rows.filter(
    (row) => row.threadRoot === root && row.seq !== UNSEQUENCED && inThreadCount(row),
  );

  return count > held.length;
}

function keptNone(): boolean {
  return false;
}

export function threadViewOf(
  drawn: DrawnThread,
  kept: (reply: ManagerThreadMessage) => boolean = keptNone,
): ManagerThreadView {
  const { id: _id, rootMessageId: _rootMessageId, root, replies, ...row } = drawn;

  const sequenced = replies.flatMap((reply) =>
    reply.seq === UNSEQUENCED ? [] : [{ reply, message: threadMessageOf(reply, row.agentId) }],
  );

  const landed = sequenced.flatMap(({ reply, message }) => (shownReply(reply) ? [message] : []));
  const latest = new Set(landed.slice(-MANAGER_THREAD_REPLIES_SHOWN));

  const shown = sequenced.flatMap(({ message }) =>
    latest.has(message) || kept(message) ? [message] : [],
  );

  const sentAt = replies.flatMap((reply) => (sendingStill(reply) ? [reply.createdAt] : []));

  return {
    ...row,
    lastActivityAt: Math.max(row.lastActivityAt, ...sentAt),
    root: threadMessageOf(root, row.agentId),
    replies: shown,
    askedEarlier: landed.filter((message) => !latest.has(message) && !kept(message)),
  };
}

export interface PinnedSources {
  readonly messages: readonly DrawnMessage[];
  readonly listed: readonly DrawnThread[];
  readonly manager: { readonly title: string | null; readonly face: ManagerFace | null };
}

const NOT_LISTED = {
  unread: false,
  readThrough: null,
  markedUnread: false,
  remindAt: null,
  remindThrough: null,
} as const;

function pinnedThreadOf(
  held: readonly DrawnMessage[],
  { listed, manager }: Pick<PinnedSources, "listed" | "manager">,
): { readonly pinnedAt: number; readonly thread: DrawnThread } | undefined {
  const pins = held.flatMap(({ pinnedAt }) => (pinnedAt === null ? [] : [pinnedAt]));
  const root = held.find((row) => row.threadRoot === null);

  if (pins.length === 0 || root === undefined) return undefined;
  const { agentId, chatId } = root;

  if (agentId === null || chatId === null) return undefined;

  const replies = held
    .filter((row) => row !== root)
    .toSorted((one, other) => one.seq - other.seq || one.createdAt - other.createdAt);

  const landed = replies.filter((reply) => reply.seq !== UNSEQUENCED && shownReply(reply));
  const listing = listed.find((thread) => thread.agentId === agentId && thread.rootId === chatId);

  return {
    pinnedAt: Math.max(...pins),
    thread: {
      ...(listing ?? NOT_LISTED),
      id: root.id,
      rootMessageId: root.id,
      agentId,
      rootId: chatId,
      rootSeq: root.seq,
      latestSeq: Math.max(root.seq, ...landed.map((reply) => reply.seq)),
      replyCount: Math.max(root.thread?.count ?? 0, landed.length),
      managerTitle: manager.title,
      managerFace: manager.face,
      lastActivityAt: Math.max(
        root.createdAt,
        root.thread?.lastAt ?? 0,
        ...landed.map((reply) => reply.createdAt),
      ),
      root,
      replies,
    },
  };
}

export function pinnedThreadsOf({
  messages,
  ...joined
}: PinnedSources): readonly ManagerThreadView[] {
  const byRoot = new Map<string | null, DrawnMessage[]>();

  for (const row of messages) {
    const root = row.threadRoot ?? row.chatId;
    byRoot.set(root, [...(byRoot.get(root) ?? []), row]);
  }

  return [...byRoot.values()]
    .flatMap((held) => pinnedThreadOf(held, joined) ?? [])
    .toSorted(
      (one, other) => other.pinnedAt - one.pinnedAt || other.thread.rootSeq - one.thread.rootSeq,
    )
    .map(({ thread }) => threadViewOf(thread, isChatPinned));
}
