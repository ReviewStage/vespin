import { Schema as EffectSchema } from "effect";
import { refuses } from "./contract/base.js";
import { LIVE_MODE, LIVE_PARAM, type LiveRowOf, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import {
  isChatPinned,
  type ManagerChatLiveMessage,
  managerChatLiveMessageSchema,
  managerChatMessageOf,
  managerChatMessageRowFields,
  slackMirroredField,
} from "./manager-chat-live.js";
import { type ManagerFace, managerFaceSchema } from "./manager-face.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";

export const MANAGER_THREADS_PAGE = 25;

export const MANAGER_THREADS_CLAIMS = {
  API_VERSION: 22,
  ASKS_API_VERSION: 28,
  PINS_API_VERSION: 37,
  LOADED: "1",
  ASKS: "2",
  PINS: "3",
  UNSERVED: "",
} as const;

export const MANAGER_THREAD_REPLIES_SHOWN = 3;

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
  mentionsUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  asksReader: EffectSchema.optionalKey(EffectSchema.Boolean),
  pinned: EffectSchema.optionalKey(EffectSchema.Boolean),
  readThrough: EffectSchema.NullOr(countedNumber),
  markedUnread: EffectSchema.Boolean,
  remindAt: EffectSchema.NullOr(countedNumber),
  remindThrough: EffectSchema.NullOr(countedNumber),
  remindMessageId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  setAside: EffectSchema.optionalKey(EffectSchema.Boolean),
  doneThrough: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
});

const SHOWN_IDS = EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String));

const THREADS = liveRows({
  row: threadRowSchema,
  key: "rootSeq",
  order: [["latestSeq", ORDER.DESC]],
});

const MESSAGES = liveRows({
  row: EffectSchema.Struct({
    agentId: EffectSchema.String,
    ...managerChatMessageRowFields,
    ...slackMirroredField,
  }),
  key: "seq",
  order: [["seq", ORDER.DESC]],
});

export const MANAGER_THREADS_READ = liveRead({
  name: "managerThreads",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_THREADS,
  params: {
    before: LIVE_PARAM.OPTIONAL_TEXT,
    claims: LIVE_PARAM.SERVED,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { threads: THREADS, messages: MESSAGES },
});

export const MANAGER_THREAD_ROWS = liveRows({
  row: threadRowSchema.mapFields((fields) => ({
    ...fields,
    rootMessageId: EffectSchema.String,
    shownIds: SHOWN_IDS,
  })),
  key: "rootMessageId",
  order: [["latestSeq", ORDER.DESC]],
});

export const MANAGER_CHAT_PINS_SHOWN = 200;

export const MANAGER_CHAT_PIN_ROWS = liveRows({
  row: threadRowSchema.mapFields((fields) => ({
    ...fields,
    rootMessageId: EffectSchema.String,
    pinnedAt: countedNumber,
    shownIds: SHOWN_IDS,
  })),
  key: "rootMessageId",
  order: [["pinnedAt", ORDER.DESC]],
});

const PINNED_THREADS = liveRows({
  row: threadRowSchema.mapFields((fields) => ({ ...fields, pinnedAt: countedNumber })),
  key: "rootSeq",
  order: [["pinnedAt", ORDER.DESC]],
});

export const MANAGER_CHAT_PINS_READ = liveRead({
  name: "managerChatPins",
  path: HOSTED_SERVICE_PATH.LIVE_MANAGER_CHAT_PINS,
  params: {
    id: LIVE_PARAM.ID,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: { threads: PINNED_THREADS, messages: MESSAGES },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

type ManagerThreadRow = LiveRowOf<typeof THREADS>;

export type ManagerThreadMessage = ManagerChatLiveMessage & { readonly agentId: string };

export interface ManagerThreadView extends Omit<ManagerThreadRow, "managerFace"> {
  readonly managerFace: ManagerFace | null;
  readonly root: ManagerThreadMessage;
  readonly replies: readonly ManagerThreadMessage[];
  readonly askedEarlier: readonly ManagerThreadMessage[];
}

export interface ManagerThreadsPageView {
  readonly threads: readonly ManagerThreadView[];
  readonly before?: number;
}

const managerThreadMessageSchema = managerChatLiveMessageSchema.mapFields((fields) => ({
  ...fields,
  agentId: EffectSchema.String,
}));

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

function threadOf(message: ManagerThreadMessage): string {
  return message.threadRoot ?? message.id;
}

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

export function threadRepliesHeld(
  thread: Pick<ManagerThreadView, "askedEarlier" | "replies" | "replyCount">,
): boolean {
  return thread.askedEarlier.length + thread.replies.length >= thread.replyCount;
}

export function threadPinned(
  thread: Pick<ManagerThreadView, "pinned" | "root" | "askedEarlier" | "replies" | "replyCount">,
): boolean {
  return (
    [thread.root, ...thread.askedEarlier, ...thread.replies].some(isChatPinned) ||
    (thread.pinned === true && !threadRepliesHeld(thread))
  );
}

export function threadClaimsReader(
  thread: Pick<ManagerThreadView, "mentionsUnread" | "asksReader" | "pinned" | "remindAt">,
): boolean {
  return (
    thread.mentionsUnread === true ||
    thread.asksReader === true ||
    thread.pinned === true ||
    (thread.remindAt ?? null) !== null
  );
}

export function managerThreadsPageOf(
  rows: typeof MANAGER_THREADS_READ.rows.Type,
): ManagerThreadsPageView {
  const messages = messagesByThread(rows);
  const ordered = rows.threads.toSorted((a, b) => b.latestSeq - a.latestSeq);

  const shown = ordered.filter((row, at) => at < MANAGER_THREADS_PAGE || threadClaimsReader(row));

  const threads = shown.flatMap((row): ManagerThreadView[] => {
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

export function managerChatPinsOf(
  rows: typeof MANAGER_CHAT_PINS_READ.rows.Type,
): ManagerThreadsPageView {
  const messages = messagesByThread(rows);
  const ordered = rows.threads.toSorted((a, b) => b.pinnedAt - a.pinnedAt || b.rootSeq - a.rootSeq);

  const threads = ordered.flatMap(({ pinnedAt: _pinnedAt, ...row }): ManagerThreadView[] => {
    const held = messages.get(row.agentId)?.get(row.rootId) ?? [];
    const [root, ...replies] = held;

    if (root === undefined || root.id !== row.rootId) return [];
    const latest = Math.max(0, replies.length - MANAGER_THREAD_REPLIES_SHOWN);
    const shown = replies.filter((reply, at) => at >= latest || isChatPinned(reply));
    const kept = new Set(shown);

    return [
      {
        ...row,
        root,
        replies: shown,
        askedEarlier: replies.filter((reply) => !kept.has(reply)),
      },
    ];
  });

  return { threads };
}

export function withChatReplies(
  thread: ManagerThreadView,
  chat: readonly ManagerChatLiveMessage[] | undefined,
): ManagerThreadView {
  if (chat === undefined) return thread;
  const held = [thread.root, ...thread.askedEarlier, ...thread.replies];
  const newest = Math.max(...held.map((message) => message.seq));

  const laid = chat
    .filter(
      (message) =>
        message.threadRoot === thread.rootId && message.settlesAsk !== true && message.seq > newest,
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

type ThreadMessagesStep = (
  messages: readonly ManagerThreadMessage[],
) => readonly ManagerThreadMessage[];

function threadWithMessages(
  thread: ManagerThreadView,
  agentId: string,
  step: ThreadMessagesStep,
): ManagerThreadView {
  if (thread.agentId !== agentId) return thread;
  const [root = thread.root] = step([thread.root]);
  const askedEarlier = step(thread.askedEarlier);
  const replies = step(thread.replies);

  return root === thread.root && askedEarlier === thread.askedEarlier && replies === thread.replies
    ? thread
    : { ...thread, root, askedEarlier, replies };
}

export function threadsWithMessages<Page extends ManagerThreadsPageView>(
  page: Page,
  agentId: string,
  step: ThreadMessagesStep,
): Page {
  const threads = page.threads.map((thread) => threadWithMessages(thread, agentId, step));

  return threads.every((thread, at) => thread === page.threads[at]) ? page : { ...page, threads };
}

export function pinnedThreadsOnly<Page extends ManagerThreadsPageView>(page: Page): Page {
  const threads = page.threads.filter((thread) =>
    [thread.root, ...thread.askedEarlier, ...thread.replies].some(isChatPinned),
  );

  return threads.length === page.threads.length ? page : { ...page, threads };
}

export function threadClientKeys(thread: ManagerThreadView): ReadonlySet<string> {
  return new Set(
    [thread.root, ...thread.askedEarlier, ...thread.replies].map((message) => message.clientKey),
  );
}
