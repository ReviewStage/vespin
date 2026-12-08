import type { ManagerChatSending } from "@repo/features/agent-view";
import { agentAttachmentTypeOf } from "@repo/features/agent-wire";
import { chatMessageOfRow } from "@repo/features/messages-live";
import type { OlderAskNamed } from "@repo/features/older-reads";
import { SURFACE_FAMILY, SURFACE_PLACEHOLDER, type SurfaceKind } from "@repo/features/surface-open";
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
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActResult } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { poolRowsRetryMutation, poolThreadRetryMutation } from "../live-reads.js";
import { usePoolRows, usePoolThreadRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { appStateQuery, selectSyncApplied } from "../use-app-state.js";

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

function sentAttachments(row: PooledMessage): ManagerChatSending["attachments"] {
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

function chatOfRows(rows: readonly PooledMessage[], more: boolean): AppManagerChat {
  const kept = rows
    .filter((row) => row.seq !== UNSEQUENCED)
    .toSorted((one, other) => other.seq - one.seq);

  const sending = rows
    .filter((row) => row.seq === UNSEQUENCED)
    .toSorted((one, other) => one.createdAt - other.createdAt)
    .map(sendingOf);

  const oldest = kept.at(-1);

  return {
    messages: kept.map(chatMessageOfRow),
    sending,
    ...(more && oldest !== undefined ? { before: oldest.seq } : undefined),
  };
}

export function useMessagesFromDevice(): boolean {
  return useQuery({ ...appStateQuery, select: SELECT_MESSAGES_APPLIED }).data === true;
}

export function threadReadOf(
  chat: AppManagerChat | undefined,
  root: string,
): AppManagerChatThread | undefined {
  if (chat === undefined) return undefined;
  const { messages, before } = chat;
  const held = messages.find((message) => message.id === root);
  const replies = messages.filter((message) => message.id !== root);
  const oldest = replies.at(-1)?.seq ?? held?.seq;

  return {
    messages: replies,
    ...(before === undefined || oldest === undefined ? undefined : { before: oldest }),
    ...(held === undefined ? undefined : { root: held }),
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
}

export function useMessagesOpenSpan(open: MessagesOpen): void {
  const { shown, subject, kind, switched, heldSome, heldNewest, rows } = open;
  const opening = useRef<SurfaceOpening | undefined>(undefined);
  const heldNow = useRef({ heldSome, heldNewest });
  heldNow.current = { heldSome, heldNewest };

  useEffect(() => {
    if (!shown) return;
    const held = heldNow.current;

    opening.current = beginSurfaceOpen(
      {
        family: SURFACE_FAMILY.MESSAGES,
        kind,
        switched,
        heldSome: held.heldSome,
        heldNewest: held.heldNewest,
        placeholder: held.heldSome ? SURFACE_PLACEHOLDER.NONE : SURFACE_PLACEHOLDER.SKELETON,
      },
      subject,
    );

    return () => {
      opening.current = undefined;
    };
  }, [shown, subject, kind, switched]);

  useEffect(() => {
    const begun = opening.current;

    if (begun === undefined || !heldNewest) return;
    opening.current = undefined;
    endSurfaceOpen(begun, rows);
  }, [heldNewest, rows, shown, subject, kind, switched]);
}
