import type { UndeliveredReply } from "@repo/features/inbox-undelivered";
import { type InboxItem, type InboxMessage, inboxThreadWithOlder } from "@repo/features/inbox-wire";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { chatMessageOfRow } from "@repo/features/messages-live";
import { UNSEQUENCED } from "@repo/host/pool-rows";
import { useCallback, useMemo } from "react";
import type { ChatMarks } from "./chat-message-actions.js";
import {
  type ItemThreadDrawn,
  type ItemThreadOverlay,
  itemThreadDrawn,
  useItemThreadRows,
} from "./item-thread-rows.js";
import { useChatPin } from "./manager-chat-pins.js";
import { useChatReact } from "./manager-chat-reactions.js";
import { useMessagesFromDevice } from "./thread-rows.js";
import {
  answersSent,
  type PendingInboxReply,
  pendingRepliesOn,
  type TaskInboxControl,
  undeliveredRepliesOn,
} from "./use-task-inbox.js";
import { type ThreadOlder, useThreadOlder } from "./use-thread-older.js";

type ItemReplies = Pick<TaskInboxControl, "pendingReplies" | "undelivered">;

export interface ItemThread {
  readonly thread: readonly InboxMessage[];
  readonly pending: readonly PendingInboxReply[];
  readonly undelivered: readonly UndeliveredReply[];
  readonly answering: InboxItem | undefined;
  readonly older: ThreadOlder;
  readonly marksOf: (messageId: string) => ChatMarks | undefined;
}

const NO_MESSAGES: readonly InboxMessage[] = [];
const NO_PENDING: readonly PendingInboxReply[] = [];
const NO_UNDELIVERED: readonly UndeliveredReply[] = [];
const NO_MARKED: ReadonlyMap<string, ManagerChatLiveMessage> = new Map();

function answeredOnPool(
  drawn: ItemThreadDrawn,
  replies: readonly PendingInboxReply[] | undefined,
  readerId: string | undefined,
): ItemThreadDrawn {
  const answering = answersSent(drawn.answering, replies, readerId);
  const thread = answering.thread ?? drawn.thread;

  const held = new Set(
    thread.flatMap((message) => (message.clientKey === undefined ? [] : [message.clientKey])),
  );

  return {
    ...drawn,
    thread,
    answering,
    pending: drawn.pending.filter((reply) => !held.has(reply.key)),
  };
}

function withOlderPages(
  item: InboxItem | undefined,
  thread: readonly InboxMessage[],
  overlays: ItemThreadOverlay,
): ItemThreadOverlay & Pick<ItemThread, "thread" | "answering"> {
  return {
    ...overlays,
    thread,
    answering: item === undefined ? undefined : { ...item, thread },
  };
}

function useRowMarks(
  rows: ReturnType<typeof useItemThreadRows>["rows"],
  agentId: string,
): (messageId: string) => ChatMarks | undefined {
  const react = useChatReact(agentId);
  const pin = useChatPin(agentId);

  const marked = useMemo(
    () =>
      rows === undefined
        ? NO_MARKED
        : new Map(
            rows.flatMap((row) =>
              row.seq === UNSEQUENCED ? [] : [[row.id, chatMessageOfRow(row)] as const],
            ),
          ),
    [rows],
  );

  return useCallback(
    (messageId: string): ChatMarks | undefined => {
      const message = marked.get(messageId);

      return message === undefined ? undefined : { message, react, pin };
    },
    [marked, react, pin],
  );
}

export function useItemMarks(
  itemId: string,
  agentId: string,
): (messageId: string) => ChatMarks | undefined {
  const fromDevice = useMessagesFromDevice();

  return useRowMarks(useItemThreadRows(fromDevice ? itemId : undefined).rows, agentId);
}

export function useItemThread(
  item: InboxItem | undefined,
  agentId: string,
  workspaceId: string | undefined,
  replies: ItemReplies | undefined,
  readerId: string | undefined,
): ItemThread {
  const carried = item?.thread ?? NO_MESSAGES;
  const fromDevice = useMessagesFromDevice();
  const pooled = useItemThreadRows(fromDevice ? item?.id : undefined);
  const heldOlder = useThreadOlder(item?.id, fromDevice ? undefined : workspaceId, carried);
  const older = fromDevice ? pooled.older : heldOlder;
  const pendingReplies = replies?.pendingReplies;
  const undeliveredHeld = replies?.undelivered;

  const fromPool = pooled.rows !== undefined;

  const overlayPending = useMemo(() => {
    if (pendingReplies === undefined || item === undefined) return NO_PENDING;

    return fromPool
      ? (pendingReplies.get(item.id) ?? NO_PENDING)
      : pendingRepliesOn(pendingReplies, item);
  }, [pendingReplies, item, fromPool]);

  const overlayUndelivered = useMemo(
    () =>
      pendingReplies === undefined || undeliveredHeld === undefined || item === undefined
        ? NO_UNDELIVERED
        : undeliveredRepliesOn({ pendingReplies, undelivered: undeliveredHeld }, item),
    [pendingReplies, undeliveredHeld, item],
  );

  const drawn = useMemo(
    () =>
      pooled.rows === undefined || item === undefined
        ? withOlderPages(item, inboxThreadWithOlder(carried, older.messages), {
            pending: overlayPending,
            undelivered: overlayUndelivered,
          })
        : answeredOnPool(
            itemThreadDrawn(pooled.rows, item, {
              pending: overlayPending,
              undelivered: overlayUndelivered,
            }),
            pendingReplies?.get(item.id),
            readerId,
          ),
    [
      pooled.rows,
      item,
      carried,
      older.messages,
      overlayPending,
      overlayUndelivered,
      pendingReplies,
      readerId,
    ],
  );

  const marksOf = useRowMarks(pooled.rows, agentId);

  return { ...drawn, older, marksOf };
}
