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
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { poolRowsRetryMutation } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { appStateQuery, selectExperiment } from "../use-app-state.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

type MessagesIndex = PoolKindIndex<typeof POOL_KIND.MESSAGE>;

const BASE64_MARK = ";base64,";

const SELECT_MESSAGES_ON = selectExperiment(SYNC_FAMILY.MESSAGES.switch);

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
  readonly ids: ReadonlyMap<string, string>;
  readonly older: ThreadOlder<Ask>;
}

type OlderAsk = OlderAskNamed & { readonly before: number };

const NO_IDS: ReadonlyMap<string, string> = new Map();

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
  return useQuery({ ...appStateQuery, select: SELECT_MESSAGES_ON }).data === true;
}

function idsByChat(rows: readonly PooledMessage[]): ReadonlyMap<string, string> {
  return new Map(
    rows.flatMap((row) => (row.chatId === null ? [] : [[row.chatId, row.id] as const])),
  );
}

export function threadReadOf(
  chat: AppManagerChat | undefined,
  root: string,
): AppManagerChatThread | undefined {
  if (chat === undefined) return undefined;
  const { messages, before } = chat;
  const held = messages.find((message) => message.id === root);

  return {
    messages: messages.filter((message) => message.id !== root),
    ...(before === undefined ? undefined : { before }),
    ...(held === undefined ? undefined : { root: held }),
  };
}

export function useThreadRows<Ask extends OlderAsk>(
  index: MessagesIndex,
  value: string | undefined,
): ThreadRows<Ask> {
  const window = usePoolRows(POOL_KIND.MESSAGE, index, value);
  const [whole, setWhole] = useState<string | undefined>(undefined);
  const more = value !== undefined && whole !== value;
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const { mutate: reread } = useMutation(poolRowsRetryMutation());

  const retry = useCallback(() => {
    if (value !== undefined) reread({ kind: POOL_KIND.MESSAGE, index, value });
  }, [reread, index, value]);

  const chat = useMemo(
    () => (rows === undefined ? undefined : chatOfRows(rows, more)),
    [rows, more],
  );

  const ids = useMemo(() => (rows === undefined ? NO_IDS : idsByChat(rows)), [rows]);

  const {
    mutate: readOlder,
    isPending,
    isError,
    variables,
    data,
  } = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));

  const [asked, setAsked] = useState<Ask | undefined>(undefined);

  const mutate = useCallback(
    (older: Ask) => {
      if (value === undefined) return;
      setAsked(older);
      readOlder(
        { kind: POOL_KIND.MESSAGE, index, value },
        {
          onSuccess: (answer) => {
            if ("more" in answer && !answer.more) setWhole(value);
          },
        },
      );
    },
    [index, value, readOlder],
  );

  const answered = data === undefined || !("more" in data) ? undefined : { landed: data.more };

  return {
    chat,
    failed: window.status === WINDOW_READ.FAILED,
    retry,
    ids,
    older: {
      mutate,
      isPending,
      isError,
      variables: variables === undefined ? undefined : asked,
      data: answered,
    },
  };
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
