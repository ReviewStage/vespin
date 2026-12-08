import { messageFailureWords } from "@repo/features/agent-refusal-words";
import type { UndeliveredReply } from "@repo/features/inbox-undelivered";
import {
  addressedToOf,
  type InboxItem,
  type InboxMessage,
  inboxFileOfRow,
  inboxThreadOrder,
  standingAsk,
} from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, UNSEQUENCED } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { usePoolRows } from "../pool-rows.js";
import type { PendingInboxReply } from "./use-task-inbox.js";
import type { ThreadOlder } from "./use-thread-older.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

type Refused = PooledMessage & { readonly refused: { readonly failure: string } };

export interface ItemThreadOverlay {
  readonly pending: readonly PendingInboxReply[];
  readonly undelivered: readonly UndeliveredReply[];
}

export interface ItemThreadDrawn extends ItemThreadOverlay {
  readonly thread: readonly InboxMessage[];
}

export interface ItemThreadRows {
  readonly rows: readonly PooledMessage[] | undefined;
  readonly older: ThreadOlder;
}

const NO_MESSAGES: readonly InboxMessage[] = [];

function sentKey(row: PooledMessage): string {
  return row.clientKey ?? row.id;
}

function isRefused(row: PooledMessage): row is Refused {
  return row.refused !== undefined && "failure" in row.refused;
}

function openAskOf(kept: readonly PooledMessage[]): string | null {
  const asking = kept.filter((row) => row.ask !== null);

  return asking.length === 0
    ? null
    : asking.reduce((newest, row) => (row.seq > newest.seq ? row : newest)).id;
}

function threadMessageOf(
  row: PooledMessage,
  item: InboxItem,
  openAsk: string | null,
): InboxMessage {
  const files = row.files.map(inboxFileOfRow);

  return {
    id: row.id,
    author: row.author,
    ...(row.userId === null || row.name === null
      ? undefined
      : { member: { userId: row.userId, name: row.name } }),
    text: row.text,
    ...(files.length === 0 ? undefined : { files }),
    ...(row.ask === null
      ? undefined
      : {
          ask: standingAsk(row.ask, row.id, {
            status: item.status,
            openAskMessageId: openAsk,
            closedReason: item.closedReason ?? null,
          }),
        }),
    ...(row.answers === null ? undefined : { answers: row.answers }),
    ...addressedToOf(row),
    ...(row.clientKey === null ? undefined : { clientKey: row.clientKey }),
    createdAt: row.createdAt,
  };
}

function pendingOf(row: PooledMessage): PendingInboxReply {
  return {
    key: sentKey(row),
    text: row.text,
    attachments: [],
    ...(row.answers === null ? undefined : { answers: row.answers }),
    at: row.createdAt,
  };
}

function undeliveredOf(row: Refused, item: InboxItem): UndeliveredReply {
  const { failure } = row.refused;

  return {
    key: sentKey(row),
    taskId: null,
    itemId: item.id,
    text: row.text,
    attachments: [],
    files: row.files.length,
    ...(row.answers === null ? undefined : { answers: row.answers }),
    at: row.createdAt,
    why: messageFailureWords(failure),
    failed: { failure },
  };
}

export function itemThreadDrawn(
  rows: readonly PooledMessage[],
  item: InboxItem,
  overlay: ItemThreadOverlay,
): ItemThreadDrawn {
  const kept = rows.filter((row) => row.seq !== UNSEQUENCED);
  const failedKeys = new Set(overlay.undelivered.map((reply) => reply.key));

  const unfailed = rows
    .filter((row) => row.seq === UNSEQUENCED && !failedKeys.has(sentKey(row)))
    .toSorted((one, other) => one.createdAt - other.createdAt);

  const openAsk = openAskOf(kept);
  const held = new Set(rows.map(sentKey));

  return {
    thread: kept.toSorted(inboxThreadOrder).map((row) => threadMessageOf(row, item, openAsk)),
    pending: [
      ...unfailed.flatMap((row) => (isRefused(row) ? [] : [pendingOf(row)])),
      ...overlay.pending.filter((reply) => !held.has(reply.key)),
    ],
    undelivered: [
      ...overlay.undelivered,
      ...unfailed.flatMap((row) => (isRefused(row) ? [undeliveredOf(row, item)] : [])),
    ],
  };
}

export function useItemThreadRows(itemId: string | undefined): ItemThreadRows {
  const window = usePoolRows(POOL_KIND.MESSAGE, POOL_INDEX.ITEM, itemId);
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));
  const { mutate: readEarlier } = olderRead;
  const [whole, setWhole] = useState<string | undefined>(undefined);
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const more = itemId !== undefined && whole !== itemId && rows !== undefined;

  const readOlder = useCallback(() => {
    if (itemId === undefined) return;

    readEarlier(
      { kind: POOL_KIND.MESSAGE, index: POOL_INDEX.ITEM, value: itemId },
      {
        onSuccess: (answer) => {
          if ("more" in answer && !answer.more) setWhole(itemId);
        },
      },
    );
  }, [readEarlier, itemId]);

  const older = useMemo(
    (): ThreadOlder => ({
      messages: NO_MESSAGES,
      load: more && !olderRead.isPending && !olderRead.isError ? readOlder : undefined,
      retry: readOlder,
      loading: olderRead.isPending,
      failed: olderRead.isError,
    }),
    [more, olderRead.isPending, olderRead.isError, readOlder],
  );

  return { rows, older };
}
