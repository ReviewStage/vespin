import type { ManagerChatSending } from "@repo/features/agent-view";
import { agentAttachmentTypeOf, type MessageAttachment } from "@repo/features/agent-wire";
import {
  addressedToOf,
  type InboxAskStanding,
  type InboxItem,
  type InboxMessage,
  inboxFileOfRow,
  inboxThreadOrder,
  standingAsk,
} from "@repo/features/inbox-wire";
import { chatMessageOfRow } from "@repo/features/messages-live";
import {
  type OlderAskNamed,
  type OlderReadStanding,
  olderAskedHere,
} from "@repo/features/older-reads";
import { SURFACE_FAMILY, type SurfaceKind } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import type { AppManagerChat, AppManagerChatThread } from "@repo/host/app-state";
import {
  type MessagesIndex,
  POOL_KIND,
  type PoolKindRows,
  UNSEQUENCED,
} from "@repo/host/pool-rows";
import { type ReadWindow, WINDOW_READ, windowRows } from "@repo/host/read-window";
import { threadMissesReplies } from "@repo/host/thread-view";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { usePoolRowsRead, usePoolThreadRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { selectSyncApplied, useAppStateSlice } from "../use-app-state.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

const BASE64_MARK = ";base64,";

const SELECT_MESSAGES_APPLIED = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export interface ThreadOlder<Ask extends OlderAsk> {
  readonly mutate: (asked: Ask) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly variables: Ask | undefined;
  readonly data: { readonly landed: boolean } | { readonly failure: unknown } | undefined;
}

export function olderStanding<Ask extends OlderAsk>(
  older: ThreadOlder<Ask>,
  here: Ask | undefined,
): OlderReadStanding | undefined {
  const { isPending, isError, data, variables } = older;

  return olderAskedHere({ pending: isPending, threw: isError, answer: data, of: variables }, here);
}

export interface ThreadRows<Ask extends OlderAsk> {
  readonly chat: AppManagerChat | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly older: ThreadOlder<Ask>;
}

type OlderAsk = OlderAskNamed & { readonly before: number };

export function sentAttachments(row: PooledMessage): readonly MessageAttachment[] | undefined {
  const uploads = (row.uploads ?? []).values();

  const files = row.attachments.flatMap((file): MessageAttachment[] => {
    if (!("url" in file)) return [];
    const at = file.url.indexOf(BASE64_MARK);

    if (at >= 0) {
      return [
        {
          name: file.name,
          mediaType: agentAttachmentTypeOf(file.mediaType),
          data: file.url.slice(at + BASE64_MARK.length),
        },
      ];
    }

    if (file.url !== "") return [];
    const uploaded = uploads.next();

    return uploaded.done === true ? [] : [uploaded.value];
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
    ...(row.userId === null ? undefined : { sentBy: row.userId }),
    ...(row.refused === undefined || !("failure" in row.refused)
      ? undefined
      : { refused: row.refused }),
  };
}

export function inboxMessageOfRow(row: PooledMessage, standing: InboxAskStanding): InboxMessage {
  const files = row.files.map(inboxFileOfRow);

  return {
    id: row.id,
    author: row.author,
    ...(row.userId === null || row.name === null
      ? undefined
      : { member: { userId: row.userId, name: row.name } }),
    text: row.itemText ?? row.text,
    ...(files.length === 0 ? undefined : { files }),
    ...(row.ask === null ? undefined : { ask: standingAsk(row.ask, row.id, standing) }),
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

  const standing = {
    status: item.status,
    openAskMessageId: asking.id,
    closedReason: item.closedReason,
  };

  const thread = rows
    .filter((row) => row.seq !== UNSEQUENCED)
    .toSorted(inboxThreadOrder)
    .map((row) => inboxMessageOfRow(row, standing));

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
    if (row.itemId === null) continue;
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
  readonly data: { readonly more: boolean } | undefined;
}

interface RowsRead {
  readonly window: ReadWindow<PooledMessage>;
  readonly held: string | undefined;
  readonly mayHoldOlder: boolean;
  readonly retry: () => void;
  readonly readOlder: (answered: (more: boolean) => void) => void;
  readonly olderRead: RowsOlderRead;
}

function useRowsChat<Ask extends OlderAsk>(read: RowsRead): ThreadRows<Ask> {
  const { window, held, mayHoldOlder, retry, readOlder, olderRead } = read;
  const [whole, setWhole] = useState<string | undefined>(undefined);
  const [asked, setAsked] = useState<Ask | undefined>(undefined);
  const more = mayHoldOlder && held !== undefined && whole !== held;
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

  const landed = olderRead.data?.more;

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
  const { window, retry } = usePoolRowsRead(POOL_KIND.MESSAGE, index, value);
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));
  const { mutate: readEarlier } = olderRead;

  const readOlder = useCallback(
    (answered: (more: boolean) => void) => {
      if (value === undefined) return;
      readEarlier(
        { kind: POOL_KIND.MESSAGE, index, value },
        { onSuccess: (answer) => answered(answer.more) },
      );
    },
    [readEarlier, index, value],
  );

  return useRowsChat<Ask>({
    window,
    held: value,
    mayHoldOlder: true,
    retry,
    readOlder,
    olderRead,
  });
}

export function usePoolThread<Ask extends OlderAsk>(
  agentId: string,
  root: string | undefined,
): ThreadRows<Ask> {
  const { window, retry } = usePoolThreadRows(agentId, root);
  const olderRead = useMutation(actMutation(ACT_KIND.POOL_THREAD_OLDER));
  const { mutate: readEarlier } = olderRead;

  const readOlder = useCallback(
    (answered: (more: boolean) => void) => {
      if (root === undefined) return;
      readEarlier({ agentId, root }, { onSuccess: (answer) => answered(answer.more) });
    },
    [readEarlier, agentId, root],
  );

  const mayHoldOlder = useMemo(
    () => root !== undefined && threadMissesReplies(windowRows(window), root),
    [window, root],
  );

  return useRowsChat<Ask>({ window, held: root, mayHoldOlder, retry, readOlder, olderRead });
}

export interface MessagesOpen {
  readonly shown: boolean;
  readonly subject: string;
  readonly kind: SurfaceKind;
  readonly switched: boolean;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
  readonly rows: number;
}

export function useMessagesOpenSpan(open: MessagesOpen): void {
  const { shown, subject, kind, switched, heldSome, heldNewest, rows } = open;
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
  }, [shown, subject, kind, switched, page]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || !heldNewest) return;
    opening.current = undefined;
    endSurfaceOpen(begun, rows);
  }, [heldNewest, rows, shown, subject, kind, switched]);
}
