import type { InboxRow } from "@repo/features/inbox-digest";
import {
  agentHolder,
  type InboxAnyHolder,
  knownAsk,
  readersItem,
} from "@repo/features/inbox-list-model";
import { INBOX_ASK, INBOX_STATUS, openAskOf } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskMessage, chatAskOf } from "@repo/features/manager-chat-ask";
import { holderAgentOf, selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead, useInboxWholeGroupsIn } from "../inbox/inbox-groups.js";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";
import { useSendsDrawnOnRows } from "../inbox/use-thread-answer.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";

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
  return useManagerAsksRead(agentId, undefined).rows;
}

interface ManagerAsksRead {
  readonly rows: ReadonlyMap<string, InboxRow>;
  readonly asking: ReadonlyMap<string, InboxRow>;
  readonly holderOf: (itemId: string) => InboxAnyHolder | undefined;
  readonly unsentOf: (itemId: string) => InboxRow | undefined;
  readonly wholeOf: (itemId: string) => InboxThreadHeld | undefined;
  readonly read: boolean;
}

export function useManagerAsksRead(
  agentId: string | undefined,
  readerId: string | undefined,
): ManagerAsksRead {
  const reach = useMemo(
    (): InboxReach | undefined =>
      agentId === undefined ? undefined : { kind: INBOX_REACH.AGENT, agentId },
    [agentId],
  );

  const { groups: rawGroups, read } = useInboxGroupsRead(undefined, reach);
  const groups = useSendsDrawnOnRows(rawGroups);
  const wholeGroups = useInboxWholeGroupsIn(undefined, reach);
  const agentIds = useMemo(() => (agentId === undefined ? [] : [agentId]), [agentId]);
  const [listed] = useAgentRowsOf(agentIds);

  return useMemo(() => {
    const rows = new Map<string, InboxRow>();
    const asking = new Map<string, InboxRow>();
    const holders = new Map<string, InboxAnyHolder>();

    let own: InboxAnyHolder | undefined =
      listed === undefined ? undefined : agentHolder(holderAgentOf(listed));

    for (const group of reach === undefined ? [] : groups) {
      if ("agent" in group.holder && group.holder.agent.id === agentId) own = group.holder;

      for (const item of group.items) {
        if (item.agentId !== agentId) continue;
        holders.set(item.id, group.holder);
        const message = chatAskMessage(item);

        if (message !== undefined) rows.set(message, item);

        if (asksReader(item, readerId)) asking.set(item.id, item);
      }
    }

    const unsent = new Map(
      rawGroups.flatMap((group) => group.items.map((item) => [item.id, item] as const)),
    );

    const whole = new Map(
      wholeGroups.flatMap(({ holder, items }) =>
        items.map((item) => [item.id, { holder, item }] as const),
      ),
    );

    return {
      rows,
      asking,
      holderOf: (itemId) => holders.get(itemId) ?? own,
      unsentOf: (itemId) => unsent.get(itemId),
      wholeOf: (itemId) => whole.get(itemId),
      read,
    };
  }, [rawGroups, groups, wholeGroups, agentId, reach, readerId, read, listed]);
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
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const { rows, read } = useManagerAsksRead(agentId, readerId);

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
