import type { ManagerChatSending } from "@repo/features/agent-view";
import { agentAttachmentTypeOf } from "@repo/features/agent-wire";
import { chatMessageOfRow } from "@repo/features/messages-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import type { AppManagerChat } from "@repo/host/app-state";
import {
  POOL_KIND,
  type PoolKindIndex,
  type PoolKindRows,
  UNSEQUENCED,
} from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { poolRowsQuery } from "../live-reads.js";
import { usePoolRows } from "../pool-rows.js";
import { appStateQuery, selectExperiment } from "../use-app-state.js";

type PooledMessage = PoolKindRows[typeof POOL_KIND.MESSAGE];

type MessagesIndex = PoolKindIndex<typeof POOL_KIND.MESSAGE>;

const BASE64_MARK = ";base64,";

const SELECT_MESSAGES_ON = selectExperiment(SYNC_FAMILY.MESSAGES.switch);

export interface ThreadOlder {
  readonly mutate: (asked: { readonly agentId: string; readonly before: number }) => void;
  readonly isPending: boolean;
  readonly isError: boolean;
  readonly variables: { readonly agentId: string; readonly before: number } | undefined;
  readonly data: { readonly landed: boolean } | { readonly failure: unknown } | undefined;
}

export interface ThreadRows {
  readonly chat: AppManagerChat | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly older: ThreadOlder;
}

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

export function useThreadRows(index: MessagesIndex, value: string | undefined): ThreadRows {
  const window = usePoolRows(POOL_KIND.MESSAGE, index, value);
  const [whole, setWhole] = useState<string | undefined>(undefined);
  const more = value !== undefined && whole !== value;
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const client = useQueryClient();

  const retry = useCallback(() => {
    void client.resetQueries({
      queryKey: poolRowsQuery(POOL_KIND.MESSAGE, index, value).queryKey,
      exact: true,
    });
  }, [client, index, value]);

  const chat = useMemo(
    () => (rows === undefined ? undefined : chatOfRows(rows, more)),
    [rows, more],
  );

  const {
    mutate: readOlder,
    isPending,
    isError,
    variables,
    data,
  } = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));

  const [asked, setAsked] = useState<ThreadOlder["variables"]>(undefined);

  const mutate = useCallback(
    (older: { readonly agentId: string; readonly before: number }) => {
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
    older: {
      mutate,
      isPending,
      isError,
      variables: variables === undefined ? undefined : asked,
      data: answered,
    },
  };
}
