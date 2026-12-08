import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxFields } from "@repo/features/inbox-digest";
import { isUnread } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { markedNote, REMIND_REFUSED } from "@repo/features/inbox-write-words";
import { LIVE_READ } from "@repo/features/live-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { askAct, KEPT, type Kept, notKept } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useMutationCalls } from "../mutation-calls.js";
import { type PressedRows, pressRows, type RowWrite } from "../undo-stack.js";
import { appStateIn } from "../use-app-state.js";
import { keptInboxItemIn } from "./use-inbox-items.js";

type InboxRows = QueryClient;

interface MarkFields {
  readonly unread: boolean;
}

interface RemindFields {
  readonly remindAt: number | null;
  readonly remindMessageId: string | null;
}

function inboxItemIn(client: InboxRows, itemId: string): InboxItem | undefined {
  const document = appStateIn(client);
  const fed = document?.[LIVE_READ.INBOX_ITEMS].rows;
  const held = document?.[LIVE_READ.HOLDER_INBOX];

  const lists = [
    ...Object.values(fed?.[INBOX_SCOPE_KIND.TASK] ?? {}),
    ...Object.values(INBOX_SCOPE_KIND).flatMap((kind) =>
      Object.values(held?.[kind] ?? {}).map((read) => read.rows ?? []),
    ),
  ];

  for (const items of lists) {
    const item = items.find((each) => each.id === itemId);

    if (item !== undefined) return item;
  }

  return keptInboxItemIn(client, itemId)?.item;
}

function keptThreadNow(itemId: string): Promise<InboxItem | undefined> {
  return askAct(ACT_KIND.AGENTS_INBOX_KEPT_THREAD, { itemId }).then((answer) =>
    "failure" in answer ? undefined : answer.item,
  );
}

function markOf(item: InboxItem | undefined): MarkFields | undefined {
  return item === undefined ? undefined : { unread: isUnread(item) };
}

function remindOf(item: InboxItem | undefined): RemindFields | undefined {
  return item === undefined
    ? undefined
    : { remindAt: item.remindAt ?? null, remindMessageId: item.remindMessageId ?? null };
}

function inboxKept(asked: Promise<object>): Promise<Kept> {
  return asked.then((answer) => ("failure" in answer ? notKept(answer) : KEPT), notKept);
}

const INBOX_WRITE = {
  MARK: {
    read: (rows, itemId) => markOf(inboxItemIn(rows, itemId)),
    readNow: (itemId) => keptThreadNow(itemId).then(markOf),
    holds: (now, wanted) => now.unread === wanted.unread,
    kind: ACT_KIND.AGENTS_INBOX_READ_STATE,
    send: (send, itemId, { unread }) => inboxKept(send({ itemId, unread })),
    unmasked: true,
    surface: FAILURE_SURFACE.INBOX_MARK,
    refused: (_itemId, { unread }, kept, refused) => ({ words: markedNote(unread, kept, refused) }),
  } satisfies RowWrite<InboxRows, MarkFields, typeof ACT_KIND.AGENTS_INBOX_READ_STATE>,
  REMIND: {
    read: (rows, itemId) => remindOf(inboxItemIn(rows, itemId)),
    readNow: (itemId) => keptThreadNow(itemId).then(remindOf),
    holds: (now, wanted) =>
      now.remindAt === wanted.remindAt && now.remindMessageId === wanted.remindMessageId,
    kind: ACT_KIND.AGENTS_INBOX_REMIND,
    send: (send, itemId, { remindAt, remindMessageId }) =>
      inboxKept(
        send(
          remindAt === null || remindMessageId === null
            ? { itemId, until: remindAt }
            : { itemId, until: remindAt, messageId: remindMessageId },
        ),
      ),
    unmasked: true,
    surface: FAILURE_SURFACE.INBOX_MARK,
    refused: (itemId, { remindAt }) => ({
      words: remindAt === null ? REMIND_REFUSED.CLEAR : REMIND_REFUSED.SET,
      about: { inboxItemId: itemId },
    }),
  } satisfies RowWrite<InboxRows, RemindFields, typeof ACT_KIND.AGENTS_INBOX_REMIND>,
} as const;

export interface InboxPresses {
  readonly remind: (
    items: readonly InboxFields[],
    until: number | null,
    messageId?: string,
  ) => PressedRows;
  readonly mark: (items: readonly InboxFields[], unread: boolean) => PressedRows;
}

export function useInboxPresses(): InboxPresses {
  const client = useQueryClient();
  const { mutateAsync: sendMark } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_READ_STATE));
  const { mutateAsync: sendRemind } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_REMIND));
  const rows = useCallback(() => client, [client]);

  return useMemo(
    () => ({
      remind: (items, until, messageId) =>
        pressRows(
          INBOX_WRITE.REMIND,
          { rows, send: sendRemind },
          items.map((item) => ({
            id: item.id,
            after: {
              remindAt: until,
              remindMessageId: until === null ? null : (messageId ?? null),
            },
          })),
        ),
      mark: (items, unread) =>
        pressRows(
          INBOX_WRITE.MARK,
          { rows, send: sendMark },
          items.map((item) => ({ id: item.id, after: { unread } })),
        ),
    }),
    [rows, sendMark, sendRemind],
  );
}
