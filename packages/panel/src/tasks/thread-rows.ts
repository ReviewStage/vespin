import type { ManagerChatSending } from "@repo/features/agent-view";
import { agentAttachmentTypeOf } from "@repo/features/agent-wire";
import {
  addressedToOf,
  type InboxItem,
  type InboxMessage,
  inboxFileOfRow,
  inboxThreadOrder,
  standingAsk,
} from "@repo/features/inbox-wire";
import { chatMessageOfRow } from "@repo/features/messages-live";
import type { OlderAskNamed } from "@repo/features/older-reads";
import {
  SURFACE_FAMILY,
  SURFACE_PLACEHOLDER,
  type SurfaceKind,
  type SurfacePlaceholder,
} from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import type { AppManagerChat, AppManagerChatThread } from "@repo/host/app-state";
import {
  POOL_KIND,
  type PoolKindIndex,
  type PoolKindRows,
  UNSEQUENCED,
} from "@repo/host/pool-rows";
import { type ReadWindow, WINDOW_READ } from "@repo/host/read-window";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActResult } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { poolRowsRetryMutation, poolThreadRetryMutation } from "../live-reads.js";
import { usePoolRows, usePoolThreadRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { selectSyncApplied, useAppStateSlice } from "../use-app-state.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

type MessagesIndex = PoolKindIndex<typeof POOL_KIND.MESSAGE>;

const BASE64_MARK = ";base64,";

const SELECT_MESSAGES_APPLIED = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export interface ThreadOlder<Ask extends OlderAsk> {
  readonly mutate: (asked: Ask) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly variables: Ask | undefined;
  readonly data: { readonly landed: boolean } | { readonly failure: unknown } | undefined;
}

export interface ThreadRows<Ask extends OlderAsk> {
  readonly chat: AppManagerChat | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly older: ThreadOlder<Ask>;
}

type OlderAsk = OlderAskNamed & { readonly before: number };

export function sentAttachments(row: PooledMessage): ManagerChatSending["attachments"] {
  const files = row.attachments.flatMap((file) => {
    if (!("url" in file)) return [];
    const at = file.url.indexOf(BASE64_MARK);

    return at < 0
      ? []
      : [
          {
            name: file.name,
            mediaType: agentAttachmentTypeOf(file.mediaType),
            data: file.url.slice(at + BASE64_MARK.length),
          },
        ];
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
    ...(row.name === null ? undefined : { sentBy: row.name }),
    ...(row.refused === undefined || !("failure" in row.refused)
      ? undefined
      : { refused: row.refused }),
  };
}

type AskedItem = NonNullable<PooledMessage["item"]>;

function askedMessageOf(row: PooledMessage, item: AskedItem, openAsk: string): InboxMessage {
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
            closedReason: item.closedReason,
          }),
        }),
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
  const thread = rows.toSorted(inboxThreadOrder).map((row) => askedMessageOf(row, item, asking.id));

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
    if (row.agentId !== null || row.itemId === null) continue;
    byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
  }

  if (agentId == null || byItem.size === 0) return undefined;

  return [...byItem.values()].flatMap((asked) => askedItemOf(agentId, asked) ?? []);
}

function chatOfRows(rows: readonly PooledMessage[], more: boolean): AppManagerChat {
  const asks = askedItemsOf(rows);

  const kept = rows
    .filter((row) => row.agentId !== null)
    .filter((row) => row.seq !== UNSEQUENCED)
    .toSorted((one, other) => other.seq - one.seq);

  const sending = rows
    .filter((row) => row.agentId !== null && row.seq === UNSEQUENCED)
    .toSorted((one, other) => one.createdAt - other.createdAt)
    .map(sendingOf);

  const oldest = kept.at(-1);

  return {
    messages: kept.map(chatMessageOfRow),
    sending,
    ...(more && oldest !== undefined ? { before: oldest.seq } : undefined),
    ...(asks === undefined ? undefined : { asks }),
  };
}

export function useMessagesFromDevice(): boolean {
  return useAppStateSlice(SELECT_MESSAGES_APPLIED) === true;
}

export function threadReadOf(
  chat: AppManagerChat | undefined,
  root: string,
): AppManagerChatThread | undefined {
  if (chat === undefined) return undefined;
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

interface RowsOlderRead {
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly variables: unknown;
  readonly data: OlderAnswer | undefined;
}

interface RowsRead {
  readonly window: ReadWindow<PooledMessage>;
  readonly held: string | undefined;
  readonly retry: () => void;
  readonly readOlder: (answered: (more: boolean) => void) => void;
  readonly olderRead: RowsOlderRead;
}

type OlderAnswer =
  | ActResult<typeof ACT_KIND.POOL_ROWS_OLDER>
  | ActResult<typeof ACT_KIND.POOL_THREAD_OLDER>;

function moreOf(answer: OlderAnswer | undefined): boolean | undefined {
  return answer !== undefined && "more" in answer ? answer.more : undefined;
}

function useRowsChat<Ask extends OlderAsk>(read: RowsRead): ThreadRows<Ask> {
  const { window, held, retry, readOlder, olderRead } = read;
  const [whole, setWhole] = useState<string | undefined>(undefined);
  const [asked, setAsked] = useState<Ask | undefined>(undefined);
  const more = held !== undefined && whole !== held;
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;

  const chat = useMemo(
    () => (rows === undefined ? undefined : chatOfRows(rows, more)),
    [rows, more],
  );

  const mutate = useCallback(
    (older: Ask) => {
      if (held === undefined) return;
      setAsked(older);
      readOlder((landed) => {
        if (!landed) setWhole(held);
      });
    },
    [held, readOlder],
  );

  const landed = moreOf(olderRead.data);

  return {
    chat,
    failed: window.status === WINDOW_READ.FAILED,
    retry,
    older: {
      mutate,
      isPending: olderRead.isPending,
      isError: olderRead.isError,
      variables: olderRead.variables === undefined ? undefined : asked,
      data: landed === undefined ? undefined : { landed },
    },
  };
}

export function useThreadRows<Ask extends OlderAsk>(
  index: MessagesIndex,
  value: string | undefined,
): ThreadRows<Ask> {
  const window = usePoolRows(POOL_KIND.MESSAGE, index, value);
  const { mutate: reread } = useMutation(poolRowsRetryMutation());
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));
  const { mutate: readEarlier } = olderRead;

  const retry = useCallback(() => {
    if (value !== undefined) reread({ kind: POOL_KIND.MESSAGE, index, value });
  }, [reread, index, value]);

  const readOlder = useCallback(
    (answered: (more: boolean) => void) => {
      if (value === undefined) return;
      readEarlier(
        { kind: POOL_KIND.MESSAGE, index, value },
        { onSuccess: (answer) => answered(moreOf(answer) ?? true) },
      );
    },
    [readEarlier, index, value],
  );

  return useRowsChat<Ask>({ window, held: value, retry, readOlder, olderRead });
}

export function usePoolThread<Ask extends OlderAsk>(
  agentId: string,
  root: string | undefined,
): ThreadRows<Ask> {
  const window = usePoolThreadRows(agentId, root);
  const { mutate: reread } = useMutation(poolThreadRetryMutation());
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_THREAD_OLDER));
  const { mutate: readEarlier } = olderRead;

  const retry = useCallback(() => {
    if (root !== undefined) reread({ agentId, root });
  }, [reread, agentId, root]);

  const readOlder = useCallback(
    (answered: (more: boolean) => void) => {
      if (root === undefined) return;
      readEarlier({ agentId, root }, { onSuccess: (answer) => answered(moreOf(answer) ?? true) });
    },
    [readEarlier, agentId, root],
  );

  return useRowsChat<Ask>({ window, held: root, retry, readOlder, olderRead });
}

export interface MessagesOpen {
  readonly shown: boolean;
  readonly subject: string;
  readonly kind: SurfaceKind;
  readonly switched: boolean;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
  readonly rows: number;
  readonly whileReading?: SurfacePlaceholder;
}

export function useMessagesOpenSpan(open: MessagesOpen): void {
  const { shown, subject, kind, switched, heldSome, heldNewest, rows } = open;
  const whileReading = open.whileReading ?? SURFACE_PLACEHOLDER.SKELETON;
  const page = useKeptShown();
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const heldNow = useRef({ heldSome, heldNewest, rows });
  heldNow.current = { heldSome, heldNewest, rows };

  useEffect(() => {
    if (!shown) return;

    return whileKeptShown(page, () => {
      const held = heldNow.current;

      const begun = beginSurfaceOpen(
        {
          family: SURFACE_FAMILY.MESSAGES,
          kind,
          switched,
          heldSome: held.heldSome,
          heldNewest: held.heldNewest,
          placeholder: held.heldSome ? SURFACE_PLACEHOLDER.NONE : whileReading,
        },
        subject,
      );

      if (begun !== undefined && held.heldNewest) {
        endSurfaceOpen(begun, held.rows);

        return undefined;
      }

      opening.current = begun;

      return () => {
        opening.current = undefined;
      };
    });
  }, [shown, subject, kind, switched, whileReading, page]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || !heldNewest) return;
    opening.current = undefined;
    endSurfaceOpen(begun, rows);
  }, [heldNewest, rows, shown, subject, kind, switched]);
}
