import {
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  type ManagerChatReactionPress,
} from "@repo/features/manager-chat-live";
import { MANAGER_CHAT_REACTION_FACES } from "@repo/features/manager-chat-view";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { AppStateSnapshot } from "./app-state.js";
import type { DrawnManagerThread } from "./manager-threads-pool.js";
import { pinnedRootsOf } from "./message-caps.js";
import type { PooledMessage } from "./messages-pool.js";
import { POOL_INDEX, POOL_KIND } from "./pool-rows.js";

interface Reactor {
  readonly userId: string;
  readonly name: string;
}

interface GivenReaction {
  readonly messageId: string;
  readonly kind: string;
  readonly by: Reactor;
}

export interface DeviceMarksStaged {
  readonly reactions: readonly GivenReaction[];
  readonly pins: readonly ManagerChatPinPress[];
}

let reactionPresses: readonly ManagerChatReactionPress[] = [];

let pinPresses: readonly ManagerChatPinPress[] = [];

function faceEmoji(kind: string): string {
  const face = Object.entries(MANAGER_CHAT_REACTION_FACES).find(([named]) => named === kind);

  return face?.[1].emoji ?? kind;
}

function ownPress(messageId: string, kind: string): ManagerChatReactionPress | undefined {
  return reactionPresses.findLast((press) => press.messageId === messageId && press.kind === kind);
}

function reactionFields(staged: DeviceMarksStaged, messageId: string) {
  const given = staged.reactions.filter((each) => each.messageId === messageId);
  const pressed = reactionPresses.filter((press) => press.messageId === messageId);
  const mine = (kind: string) => ownPress(messageId, kind)?.reacted === true;
  const others = (kind: string) => given.filter((each) => each.kind === kind);

  const kinds = [...new Set([...given, ...pressed].map((each) => each.kind))].filter(
    (kind) => others(kind).length > 0 || mine(kind),
  );

  return {
    reactionKinds: kinds,
    reactionCounts: kinds.map((kind) => others(kind).length + (mine(kind) ? 1 : 0)),
    reactionsReacted: kinds.map(mine),
    reactionEmoji: kinds.map((kind) => ownPress(messageId, kind)?.emoji ?? faceEmoji(kind)),
    reactorKinds: kinds.flatMap((kind) => others(kind).map(() => kind)),
    reactorNames: kinds.flatMap((kind) => others(kind).map(({ by }) => by.name)),
    reactorUserIds: kinds.flatMap((kind) => others(kind).map(({ by }) => by.userId)),
  };
}

function pinFields(staged: DeviceMarksStaged, messageId: string) {
  const pin = [...staged.pins, ...pinPresses].findLast((each) => each.messageId === messageId);

  return pin === undefined || !pin.pinned
    ? { pinnedAt: null, pinnedByName: null, pinnedById: null }
    : {
        pinnedAt: pin.pinnedAt,
        pinnedByName: pin.pinnedByName,
        pinnedById: pin.pinnedById ?? null,
      };
}

function askOf(item: InboxItem, message: InboxMessage): PooledMessage["ask"] {
  const { ask } = message;

  if (ask === undefined) return null;
  const answered = (item.thread ?? []).some((each) => each.answers?.ask === message.id);

  return answered ? { ...ask, status: INBOX_ASK_STATUS.ANSWERED } : ask;
}

interface ChatAsk {
  readonly item: InboxItem;
  readonly twin: InboxMessage;
}

function chatAskOf(
  items: readonly InboxItem[],
  agentId: string,
  chatId: string,
): ChatAsk | undefined {
  const item = items.find((each) => each.agentId === agentId && each.key === chatId);

  const twin = (item?.thread ?? []).find(
    (message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT && message.ask !== undefined,
  );

  return item === undefined || twin === undefined ? undefined : { item, twin };
}

function askedItemOf(item: InboxItem): NonNullable<PooledMessage["item"]> {
  const asked = {
    id: item.id,
    agentId: item.agentId,
    key: item.key,
    title: item.title,
    revision: item.revision,
    status: item.status,
    closedReason: item.closedReason ?? null,
    closedBy: item.closedBy ?? null,
    settledAt: item.settledAt ?? null,
    updatedAt: item.updatedAt,
  };

  return item.waitsOn === undefined ? asked : { ...asked, waitsOn: item.waitsOn };
}

function deviceRow(
  item: InboxItem,
  message: InboxMessage,
  seq: number,
  staged: DeviceMarksStaged,
  chat: PooledMessage | undefined,
): PooledMessage {
  return {
    id: message.id,
    itemId: item.id,
    agentId: chat?.agentId ?? null,
    chatId: chat?.chatId ?? null,
    seq,
    clientKey: null,
    author: message.author,
    userId: message.member?.userId ?? null,
    name: message.member?.name ?? null,
    text: chat?.text ?? message.text,
    ...(chat === undefined ? undefined : { itemText: message.text }),
    ask: askOf(item, message),
    answers: message.answers ?? null,
    addresseeId: null,
    addresseeName: null,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    growing: false,
    createdAt: message.createdAt,
    editedAt: null,
    ...reactionFields(staged, message.id),
    ...pinFields(staged, message.id),
    thread: null,
    slackMirrored: false,
    files: (message.files ?? []).map((file, position) => ({
      ...file,
      messageId: message.id,
      position,
    })),
    topLevel: true,
  };
}

function chatThreadOf(message: ManagerChatLiveMessage): PooledMessage["thread"] {
  const { thread } = message;

  return thread === undefined
    ? null
    : {
        ...thread,
        repliers: thread.repliers.map((replier) => ({
          userId: replier.kind === MANAGER_CHAT_AUTHOR.PERSON ? replier.userId : null,
          ...replier,
        })),
      };
}

function chatReactionFields(message: ManagerChatLiveMessage) {
  const reactions = message.reactions ?? [];

  return {
    reactionKinds: reactions.map(({ kind }) => kind),
    reactionCounts: reactions.map(({ count }) => count),
    reactionsReacted: reactions.map(({ reacted }) => reacted),
    reactionEmoji: reactions.map(({ kind, emoji }) => emoji ?? faceEmoji(kind)),
    reactorKinds: reactions.flatMap(({ kind, by }) => (by ?? []).map(() => kind)),
    reactorNames: reactions.flatMap(({ by }) => by ?? []),
    reactorUserIds: reactions.flatMap(({ by, byUserIds }) =>
      (by ?? []).map((_, at) => byUserIds?.[at] ?? ""),
    ),
  };
}

function chatRow(
  agentId: string,
  message: ManagerChatLiveMessage,
  items: readonly InboxItem[],
): PooledMessage {
  const asked = chatAskOf(items, agentId, message.id);
  const twin = message.inboxMessageId ?? asked?.twin.id;

  const item =
    asked?.item ?? items.find((each) => (each.thread ?? []).some((said) => said.id === twin));

  const id = twin ?? message.id;

  return {
    id,
    itemId: item?.id ?? null,
    agentId,
    chatId: message.id,
    seq: message.seq,
    clientKey: message.clientKey,
    author:
      message.authorKind === MANAGER_CHAT_AUTHOR.PERSON
        ? INBOX_MESSAGE_AUTHOR.MEMBER
        : INBOX_MESSAGE_AUTHOR.AGENT,
    userId: message.authorUserId,
    name: message.authorName,
    text: message.text,
    ...(asked === undefined ? undefined : { itemText: asked.twin.text }),
    ask: asked === undefined ? null : askOf(asked.item, asked.twin),
    answers: message.answers ?? null,
    addresseeId: null,
    addresseeName: null,
    attachments: message.attachments,
    threadRoot: message.threadRoot,
    broadcast: message.broadcast,
    turnId: message.turnId,
    lineId: message.lineId,
    growing: false,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    ...chatReactionFields(message),
    pinnedAt: message.pinnedAt ?? null,
    pinnedByName: message.pinnedByName ?? null,
    pinnedById: message.pinnedById ?? null,
    thread: chatThreadOf(message),
    slackMirrored: false,
    item: asked === undefined ? null : askedItemOf(asked.item),
    files: [],
    topLevel: message.threadRoot === null,
  };
}

function chatThreadsOf(rows: readonly PooledMessage[]) {
  const roots = rows.filter((row) => rows.some((reply) => reply.threadRoot === row.chatId));

  return Object.fromEntries(
    roots.map((root) => [
      root.chatId,
      { rows: [root, ...rows.filter((row) => row.threadRoot === root.chatId)] },
    ]),
  );
}

function threadRow(
  { root, replies, askedEarlier, ...thread }: ManagerThreadView,
  items: readonly InboxItem[],
): DrawnManagerThread {
  const row = (message: ManagerChatLiveMessage) => chatRow(thread.agentId, message, items);
  const drawn = row(root);

  return {
    ...thread,
    id: drawn.id,
    rootMessageId: drawn.id,
    root: drawn,
    replies: [...askedEarlier, ...replies].map(row),
  };
}

function pinnedRowsOf(rows: readonly PooledMessage[]): readonly PooledMessage[] {
  const roots = pinnedRootsOf(rows);

  return rows.filter((row) => roots.has(row.threadRoot ?? row.chatId ?? ""));
}

function stagedMessage(items: readonly InboxItem[], agentId: string, messageId: string): boolean {
  return items.some(
    (item) =>
      item.agentId === agentId && (item.thread ?? []).some((message) => message.id === messageId),
  );
}

export function deviceReactionPressed(
  items: readonly InboxItem[],
  agentId: string,
  press: ManagerChatReactionPress,
): boolean {
  if (!stagedMessage(items, agentId, press.messageId)) return false;
  reactionPresses = [...reactionPresses, press];

  return true;
}

export function devicePinPressed(
  items: readonly InboxItem[],
  agentId: string,
  press: ManagerChatPinPress,
): boolean {
  if (!stagedMessage(items, agentId, press.messageId)) return false;
  pinPresses = [...pinPresses, press];

  return true;
}

export function deviceMessagesAppState(
  state: AppStateSnapshot,
  items: readonly InboxItem[],
  staged: DeviceMarksStaged,
  untwinned: ReadonlySet<string>,
): AppStateSnapshot {
  const pooled = state[LIVE_READ.POOL_ROWS];
  const messages = pooled[POOL_KIND.MESSAGE] ?? {};

  const chats = Object.entries(state[LIVE_READ.MANAGER_CHAT]).flatMap(([agentId, read]) =>
    read.rows === undefined
      ? []
      : [
          {
            agentId,
            rows: read.rows.messages
              .filter((message) => !untwinned.has(message.id))
              .map((message) => chatRow(agentId, message, items)),
          },
        ],
  );

  const asking = new Map(
    chats.flatMap(({ rows }) => rows.flatMap((row) => (row.ask === null ? [] : [[row.id, row]]))),
  );

  const threads = Object.fromEntries(
    items.map((item) => [
      item.id,
      {
        rows: (item.thread ?? []).map((message, at) =>
          deviceRow(item, message, at + 1, staged, asking.get(message.id)),
        ),
      },
    ]),
  );

  const listed = Object.fromEntries(
    Object.entries(state[LIVE_READ.MANAGER_THREADS]).flatMap(([readerId, read]) =>
      read.rows === undefined
        ? []
        : [[readerId, { rows: read.rows.threads.map((thread) => threadRow(thread, items)) }]],
    ),
  );

  return {
    ...state,
    syncApplied: [...(state.syncApplied ?? []), SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      ...pooled,
      [POOL_KIND.MESSAGE]: {
        ...messages,
        [POOL_INDEX.ITEM]: threads,
        [POOL_INDEX.CHAT]: Object.fromEntries(
          chats.map(({ agentId, rows }) => [agentId, { rows: rows.filter((row) => row.topLevel) }]),
        ),
        [POOL_INDEX.PINNED]: Object.fromEntries(
          chats.map(({ agentId, rows }) => [agentId, { rows: pinnedRowsOf(rows) }]),
        ),
      },
      [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: listed },
    },
    [LIVE_READ.POOL_THREAD]: Object.fromEntries(
      chats.map(({ agentId, rows }) => [agentId, chatThreadsOf(rows)]),
    ),
  };
}
