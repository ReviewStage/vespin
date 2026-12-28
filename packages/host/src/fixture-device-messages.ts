import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type {
  ManagerChatPinPress,
  ManagerChatReactionPress,
} from "@repo/features/manager-chat-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { AppStateSnapshot } from "./app-state.js";
import { askOf, faceEmoji } from "./fixture-chats.js";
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
): AppStateSnapshot {
  const pooled = state[LIVE_READ.POOL_ROWS];
  const messages = pooled[POOL_KIND.MESSAGE] ?? {};

  const asking = new Map(
    Object.values(state[LIVE_READ.POOL_THREAD]).flatMap((threads) =>
      Object.values(threads).flatMap(({ rows }) =>
        // SAFETY: a thread's place holds message rows alone.
        ((rows ?? []) as readonly PooledMessage[]).flatMap((row) =>
          row.ask === null ? [] : [[row.id, row] as const],
        ),
      ),
    ),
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

  return {
    ...state,
    syncApplied: [...(state.syncApplied ?? []), SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      ...pooled,
      [POOL_KIND.MESSAGE]: { ...messages, [POOL_INDEX.ITEM]: threads },
    },
  };
}
