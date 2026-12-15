import type { InboxRow } from "@repo/features/inbox-digest";
import { knownAsk, readersItem } from "@repo/features/inbox-list-model";
import { INBOX_ASK, INBOX_STATUS, openAskOf } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskMessage, chatAskOf } from "@repo/features/manager-chat-ask";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { useSendsDrawnOnRows } from "../inbox/use-thread-answer.js";

function asksReader(row: InboxRow, readerId: string | undefined): boolean {
  const asking = openAskOf(row.digest.openAsks);

  return (
    row.status === INBOX_STATUS.OPEN &&
    asking !== undefined &&
    asking.ask.type !== INBOX_ASK.SETUP &&
    knownAsk(asking.ask) &&
    readersItem(row, readerId)
  );
}

export function useManagerAskRows(agentId: string | undefined): ReadonlyMap<string, InboxRow> {
  return useManagerAskRowsRead(agentId).rows;
}

interface ManagerAskRowsRead {
  readonly rows: ReadonlyMap<string, InboxRow>;
  readonly read: boolean;
}

function useManagerAskRowsRead(agentId: string | undefined): ManagerAskRowsRead {
  const reach = useMemo(
    (): InboxReach | undefined =>
      agentId === undefined ? undefined : { kind: INBOX_REACH.AGENT, agentId },
    [agentId],
  );

  const { groups: rawGroups, read } = useInboxGroupsRead(undefined, reach);
  const groups = useSendsDrawnOnRows(rawGroups);

  const rows = useMemo(() => {
    const byMessage = new Map<string, InboxRow>();

    for (const group of reach === undefined ? [] : groups) {
      for (const item of group.items) {
        const message = item.agentId === agentId ? chatAskMessage(item) : undefined;

        if (message !== undefined) byMessage.set(message, item);
      }
    }

    return byMessage;
  }, [groups, agentId, reach]);

  return { rows, read };
}

export function useAskingRows(
  agentId: string | undefined,
  readerId: string | undefined,
): ReadonlyMap<string, InboxRow> {
  const reach = useMemo(
    (): InboxReach | undefined =>
      agentId === undefined ? undefined : { kind: INBOX_REACH.AGENT, agentId },
    [agentId],
  );

  const { groups: rawGroups } = useInboxGroupsRead(undefined, reach);
  const groups = useSendsDrawnOnRows(rawGroups);

  return useMemo(
    () =>
      new Map(
        (reach === undefined ? [] : groups).flatMap((group) =>
          group.items.flatMap((item) =>
            item.agentId === agentId && asksReader(item, readerId)
              ? [[item.id, item] as const]
              : [],
          ),
        ),
      ),
    [groups, agentId, reach, readerId],
  );
}

export interface ChatThreadAskRead {
  readonly ask:
    | {
        readonly listed: InboxThreadHeld;
        readonly readerId: string | undefined;
        readonly messageId: string;
      }
    | undefined;
  readonly reading: boolean;
}

export function useChatThreadAsk(agentId: string, messages: readonly string[]): ChatThreadAskRead {
  const { rows, read } = useManagerAskRowsRead(agentId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const messageId = useMemo(
    () =>
      messages.find((id) => {
        const each = rows.get(id);

        return each !== undefined && asksReader(each, readerId);
      }),
    [rows, messages, readerId],
  );

  const row = messageId === undefined ? undefined : rows.get(messageId);

  const { listed } = useInboxThread(row?.id);

  if (!read || (row !== undefined && listed === undefined))
    return { ask: undefined, reading: true };

  if (row === undefined || messageId === undefined || listed === undefined)
    return { ask: undefined, reading: false };

  return {
    ask:
      chatAskOf(listed.item, readerId)?.kind === CHAT_ASK.READER
        ? { listed, readerId, messageId }
        : undefined,
    reading: false,
  };
}

export function useChatMessageResolve(
  agentId: string | undefined,
): (messageId: string) => (() => void) | undefined {
  const rows = useManagerAskRows(agentId);
  const { resolve } = useInboxActs();

  return useCallback(
    (messageId: string) => {
      const item = rows.get(messageId);

      return item === undefined || item.status !== INBOX_STATUS.OPEN
        ? undefined
        : () => resolve(item);
    },
    [rows, resolve],
  );
}
