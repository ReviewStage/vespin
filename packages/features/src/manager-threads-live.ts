/**
 * manager-threads-live.ts -- the Manager chat threads a member is in, across every Manager they reach, one page of them, followed over the service's held poll: the rows its statements deliver, and the page as a reader draws it.
 *
 * A thread is a root message of a Manager's chat (`manager-chat-live.ts`)
 * with at least one reply, or a root an Inbox ask of its Manager is keyed
 * by before any reply. The reader is in one where they wrote its root or a
 * reply, where its words mention them by their person link
 * (`/person/<userId>)`), or where an Inbox ask keyed by one of its messages
 * waits on them or was answered by them. A page holds the threads the latest active
 * first, by the `seq` of each one's newest reply, which orders every chat
 * at once: the newest where the query names no `before`, else those last
 * active before the `seq` it names, so a reader holding a page asks the
 * next older one by the oldest `latestSeq` it holds. The statement reads
 * one thread past the page, which says an older page stands.
 *
 * Each thread carries its Manager's title and face, its reply count, when
 * it was last active, whether it is unread for the reader and whether an
 * unread reply of it mentions them (`mentionsUnread`), and the reader's
 * mark on it (`thread_read`) as stored: how far they read it, whether they
 * marked it unread, and their reminder, which the reader weighs against
 * its own clock, as an Inbox item's. A thread is read by that mark alone,
 * never through the reader's mark of the whole chat (`agent_read`), so one
 * they never marked reads every reply of it unread; its root, a message of
 * the chat, never reads it unread. Its root, its latest
 * replies, and every older reply an Inbox ask
 * of its Manager is keyed by come as a second part, the chat read's message
 * rows with their Manager beside them, so the reader zips reactions the way
 * the chat does (`managerChatMessageOf`).
 */

import { Schema as EffectSchema } from "effect";
import { LIVE_MODE, LIVE_PARAM, type LiveRowOf, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import {
  type ManagerChatLiveMessage,
  managerChatLiveMessageSchema,
  managerChatMessageOf,
  managerChatMessageRowFields,
} from "./manager-chat-live.js";
import { type ManagerFace, managerFaceSchema } from "./manager-face.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";

/** How many threads one page holds. */
export const MANAGER_THREADS_PAGE = 50;

/** How many of a thread's replies its row carries, the latest. */
export const MANAGER_THREAD_REPLIES_SHOWN = 3;

/**
 * One thread as its row delivers it: its Manager and root by id, the root's
 * `seq`, which keys it, the `seq` of its newest reply, which orders the
 * page, how many replies it holds, when it was last active and whether that
 * is unread for the reader, and the reader's own mark on it, each instant in
 * epoch milliseconds. `readThrough` is the thread's own mark, and null
 * where they made none, whatever their mark of the whole chat.
 */
const threadRowSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  rootId: EffectSchema.String,
  rootSeq: countedNumber,
  latestSeq: countedNumber,
  replyCount: countedNumber,
  managerTitle: EffectSchema.NullOr(EffectSchema.String),
  managerFace: EffectSchema.NullOr(managerFaceSchema),
  lastActivityAt: countedNumber,
  unread: EffectSchema.Boolean,
  /** Whether a reply of it someone else wrote past the reader's mark mentions them by their person link, any reply's, not only those the row carries, and never its root; absent from a service before it. */
  mentionsUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  readThrough: EffectSchema.NullOr(countedNumber),
  markedUnread: EffectSchema.Boolean,
  remindAt: EffectSchema.NullOr(countedNumber),
  remindThrough: EffectSchema.NullOr(countedNumber),
  /** The message of the thread, its root or a reply, the reader's reminder stands on; null where it stands on the thread as a whole or none stands, and absent from a service before it. */
  remindMessageId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
});

/** The page's threads, keyed by their roots' `seq`, the latest active first. */
const THREADS = liveRows({
  row: threadRowSchema,
  key: "rootSeq",
  order: [["latestSeq", ORDER.DESC]],
});

/** The roots and latest replies of the page's threads, each a chat message's row with its Manager beside it, keyed by its `seq`, which no two messages of any chat share. */
const MESSAGES = liveRows({
  row: EffectSchema.Struct({ agentId: EffectSchema.String, ...managerChatMessageRowFields }),
  key: "seq",
  order: [["seq", ORDER.DESC]],
});

/**
 * One page of the Manager chat threads the reader is in, before the `seq`
 * its query names under `?before=`, the newest where it names none: the
 * threads, and their roots' and latest replies' messages. A `before` that
 * spells no whole number reads none.
 */
export const MANAGER_THREADS_READ = liveRead({
  name: "managerThreads",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_THREADS,
  params: {
    before: LIVE_PARAM.OPTIONAL_TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { threads: THREADS, messages: MESSAGES },
});

/** A thread's row as the statement delivers it. */
type ManagerThreadRow = LiveRowOf<typeof THREADS>;

/** A message of a thread as a reader draws it: the chat's message, its Manager beside it. */
export type ManagerThreadMessage = ManagerChatLiveMessage & { readonly agentId: string };

/** One thread as a reader draws it: its row, its root, and its latest replies, the oldest first. */
export interface ManagerThreadView extends Omit<ManagerThreadRow, "managerFace"> {
  readonly managerFace: ManagerFace | null;
  readonly root: ManagerThreadMessage;
  readonly replies: readonly ManagerThreadMessage[];
  /** Its replies older than `replies` that an Inbox ask of its Manager is keyed by, the oldest first, which find the thread an ask stands in however long ago it was asked; none from a service before it. */
  readonly askedEarlier: readonly ManagerThreadMessage[];
}

/** One page of the threads as a reader draws it: the threads, the latest active first, and the `seq` to ask the next older page before, absent where the page reaches the oldest. */
export interface ManagerThreadsPageView {
  readonly threads: readonly ManagerThreadView[];
  readonly before?: number;
}

/** A message of a thread as the devices keep it across a launch: the chat's message, its Manager beside it. */
const managerThreadMessageSchema = managerChatLiveMessageSchema.mapFields((fields) => ({
  ...fields,
  agentId: EffectSchema.String,
}));

/**
 * A page of the threads as a reader draws it (`ManagerThreadsPageView`), as
 * the devices keep it across a launch (`held-kept.ts`): each thread's row,
 * its root, its latest replies, and the older replies its asks are keyed by,
 * and where the next older page stands before.
 */
export const managerThreadsPageViewSchema = EffectSchema.Struct({
  threads: EffectSchema.Array(
    threadRowSchema.mapFields((fields) => ({
      ...fields,
      root: managerThreadMessageSchema,
      replies: EffectSchema.Array(managerThreadMessageSchema),
      askedEarlier: EffectSchema.Array(managerThreadMessageSchema),
    })),
  ),
  before: EffectSchema.optionalKey(countedNumber),
});

/** A message's thread within its Manager's chat: its own id for a root, else the root it replies in. */
function threadOf(message: ManagerThreadMessage): string {
  return message.threadRoot ?? message.id;
}

/** The messages by Manager, then by thread, each thread's the oldest first; a thread's id is unique within its Manager alone. */
function messagesByThread(
  rows: typeof MANAGER_THREADS_READ.rows.Type,
): Map<string, Map<string, ManagerThreadMessage[]>> {
  const index = new Map<string, Map<string, ManagerThreadMessage[]>>();
  const oldestFirst = rows.messages.toSorted((a, b) => a.seq - b.seq);

  for (const row of oldestFirst) {
    const message = managerChatMessageOf(row);
    const byThread = index.get(message.agentId) ?? new Map<string, ManagerThreadMessage[]>();
    const thread = byThread.get(threadOf(message)) ?? [];

    thread.push(message);
    byThread.set(threadOf(message), thread);
    index.set(message.agentId, byThread);
  }

  return index;
}

/**
 * A page of the threads from its rows: at most a page of them, the latest
 * active first, each with its root, its latest replies, and the older
 * replies its asks are keyed by, which are every reply the rows carry
 * before the latest, and where the next older page stands before, where
 * the statement read past the page. A thread whose root the rows do not
 * carry is left out.
 */
export function managerThreadsPageOf(
  rows: typeof MANAGER_THREADS_READ.rows.Type,
): ManagerThreadsPageView {
  const messages = messagesByThread(rows);
  const ordered = rows.threads.toSorted((a, b) => b.latestSeq - a.latestSeq);

  const threads = ordered.slice(0, MANAGER_THREADS_PAGE).flatMap((row): ManagerThreadView[] => {
    const held = messages.get(row.agentId)?.get(row.rootId) ?? [];
    const [root, ...replies] = held;

    if (root === undefined || root.id !== row.rootId) return [];

    const latest = Math.max(0, replies.length - MANAGER_THREAD_REPLIES_SHOWN);

    return [
      { ...row, root, replies: replies.slice(latest), askedEarlier: replies.slice(0, latest) },
    ];
  });

  const oldest = ordered.slice(0, MANAGER_THREADS_PAGE).at(-1);

  return ordered.length > MANAGER_THREADS_PAGE && oldest !== undefined
    ? { threads, before: oldest.latestSeq }
    : { threads };
}

/**
 * `thread` with the reader's own replies in it that their Manager's chat
 * read already holds and the threads read does not yet: each written past
 * the newest message the thread holds, laid after its replies, the replies
 * kept to the latest `MANAGER_THREAD_REPLIES_SHOWN` and counted, the one
 * that leaves them standing among `askedEarlier`, so a box keyed by it
 * still finds it. Note that the chat's follow lets a reply on its way go in
 * the draw its row lands in the chat (`manager-chat-follow.ts`), while the
 * threads read is a poll of its own that lands later, so a card drawn off
 * the threads read alone would draw the reply on its way, then nothing,
 * then the reply; laid in here, its row stands from that same draw, under
 * its own id, and is the threads read's own once that lands. Only the
 * reader's are laid in, since what someone else wrote weighs on the
 * thread's unread and New, which the threads read alone says. `thread`
 * itself where there is nothing to lay in.
 */
export function withChatReplies(
  thread: ManagerThreadView,
  chat: readonly ManagerChatLiveMessage[] | undefined,
  readerId: string | undefined,
): ManagerThreadView {
  if (chat === undefined || readerId === undefined) return thread;
  const held = [thread.root, ...thread.askedEarlier, ...thread.replies];
  const newest = Math.max(...held.map((message) => message.seq));

  const laid = chat
    .filter(
      (message) =>
        message.threadRoot === thread.rootId &&
        message.authorUserId === readerId &&
        message.seq > newest,
    )
    .toSorted((a, b) => a.seq - b.seq)
    .map((message): ManagerThreadMessage => ({ ...message, agentId: thread.agentId }));

  if (laid.length === 0) return thread;
  const replies = [...thread.replies, ...laid];
  const latest = Math.max(0, replies.length - MANAGER_THREAD_REPLIES_SHOWN);

  return {
    ...thread,
    replyCount: thread.replyCount + laid.length,
    replies: replies.slice(latest),
    askedEarlier: [...thread.askedEarlier, ...replies.slice(0, latest)],
  };
}

/**
 * The keys every message `thread` holds went under, its root's, its
 * replies', and its earlier asked ones', by which a reader lets a reply of
 * its own on its way go once the threads read holds its row. Note that the
 * host lets one go only once the chat read holds it, which may land after the
 * threads read, so a card drawing both would draw that reply twice meanwhile.
 */
export function threadClientKeys(thread: ManagerThreadView): ReadonlySet<string> {
  return new Set(
    [thread.root, ...thread.askedEarlier, ...thread.replies].map((message) => message.clientKey),
  );
}
