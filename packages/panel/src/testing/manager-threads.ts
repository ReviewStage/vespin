import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { type POOL_KIND, type PoolKindRows, UNSEQUENCED } from "@repo/host/pool-rows";

export type DrawnThreadRow = PoolKindRows[typeof POOL_KIND.MANAGER_THREAD];

export type DrawnMessageRow = DrawnThreadRow["root"];

export const THREADS_MANAGER = "manager-release";

export function messageRow(
  id: string,
  seq: number,
  threadRoot: string | null = null,
): DrawnMessageRow {
  return {
    id,
    itemId: null,
    agentId: THREADS_MANAGER,
    chatId: `chat-${id}`,
    seq,
    clientKey: `key-${id}`,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: "Release manager",
    text: `message ${id}`,
    ask: null,
    answers: null,
    addresseeId: null,
    addresseeName: null,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    growing: false,
    createdAt: 1_800_000_000_000 + seq,
    editedAt: null,
    reactionKinds: [],
    reactionCounts: [],
    reactionsReacted: [],
    reactionEmoji: [],
    reactorKinds: [],
    reactorNames: [],
    reactorUserIds: [],
    pinnedAt: null,
    pinnedByName: null,
    thread: null,
    slackMirrored: false,
    files: [],
    topLevel: threadRoot === null,
  };
}

export function threadRow(root: string, replies: readonly DrawnMessageRow[]): DrawnThreadRow {
  const latestSeq = Math.max(
    1,
    ...replies.flatMap((reply) => (reply.seq === UNSEQUENCED ? [] : [reply.seq])),
  );

  return {
    id: root,
    rootMessageId: root,
    agentId: THREADS_MANAGER,
    rootId: `chat-${root}`,
    rootSeq: 1,
    latestSeq,
    replyCount: replies.length,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: latestSeq,
    unread: true,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: messageRow(root, 1),
    replies,
  };
}
