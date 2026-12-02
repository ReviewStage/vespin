// use-chat-thread-ask.ts -- the Manager's ask standing in one of its chat's threads that waits on the reader, read as its Inbox thread, which the thread's box answers; an agent's threads whose ask waits on the reader, which its page answers in place; and the Resolve of each of its chat's messages that carries an open ask.

import type { InboxRow } from "@repo/features/inbox-digest";
import { knownAsk, readersItem } from "@repo/features/inbox-list-model";
import { INBOX_STATUS, openAskOf } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskMessage, chatAskOf } from "@repo/features/manager-chat-ask";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { type InboxThreadHeld, useInboxActs, useInboxThread } from "../inbox/use-inbox.js";

/** Whether a row of the Manager's stands open on one of its chat's messages, asking something this build knows of the reader (`readersItem`), as `chatAskOf` reads its whole item. */
function asksReader(row: InboxRow, readerId: string | undefined): boolean {
  const asking = openAskOf(row.digest.openAsks);

  return (
    row.status === INBOX_STATUS.OPEN &&
    asking !== undefined &&
    knownAsk(asking.ask) &&
    readersItem(row, readerId)
  );
}

/**
 * The Manager `agentId`'s own Inbox items that stand on one of its chat's
 * messages, a thread's root or a reply, by the message's id, as its own
 * Inbox reads them, in every workspace and through no scope; none for any
 * other agent where `agentId` is none.
 */
export function useManagerAskRows(agentId: string | undefined): ReadonlyMap<string, InboxRow> {
  return useManagerAskRowsRead(agentId).rows;
}

/** A Manager's items on its chat's messages, by the message's id, and whether its Inbox was read yet, so a thread tells none read from none held. */
interface ManagerAskRowsRead {
  readonly rows: ReadonlyMap<string, InboxRow>;
  readonly read: boolean;
}

/** The Manager `agentId`'s items on its chat's messages (`useManagerAskRows`), and whether its Inbox was read yet. */
function useManagerAskRowsRead(agentId: string | undefined): ManagerAskRowsRead {
  const reach = useMemo(
    (): InboxReach | undefined =>
      agentId === undefined ? undefined : { kind: INBOX_REACH.AGENT, agentId },
    [agentId],
  );

  const { groups, read } = useInboxGroupsRead(undefined, reach);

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

/**
 * The agent `agentId`'s own Inbox threads whose open ask waits on the
 * reader (`asksReader`), by the thread's id, as its own Inbox reads them, in
 * every workspace and through no scope, which its page answers in place;
 * none where `agentId` is none.
 */
export function useAskingRows(
  agentId: string | undefined,
  readerId: string | undefined,
): ReadonlyMap<string, InboxRow> {
  const reach = useMemo(
    (): InboxReach | undefined =>
      agentId === undefined ? undefined : { kind: INBOX_REACH.AGENT, agentId },
    [agentId],
  );

  const { groups } = useInboxGroupsRead(undefined, reach);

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

/** The open ask a Manager's chat thread's box holds (`useChatThreadAsk`), none where none waits on the reader, and whether it is still read. */
export interface ChatThreadAskRead {
  readonly ask:
    | { readonly listed: InboxThreadHeld; readonly readerId: string | undefined }
    | undefined;
  readonly reading: boolean;
}

/**
 * The open ask of the Manager `agentId` that stands on one of `messages`,
 * the thread's root and replies by id in the order the page prefers them,
 * the newest first, and waits on the reader, as its Inbox thread, by the
 * rule the panel's chat reads it by (`readerAskOf`): the first of those
 * messages that carries an item of the Manager's own, keyed by its id, open
 * and the reader's. None where
 * no such ask stands. Note that the Manager's items are read as its own
 * Inbox reads them, in every workspace and through no scope, so an ask in
 * another workspace than the one the phone stands in, or one put off with a
 * reminder, still stands in its thread's box; the one found is then read
 * whole for its ask.
 */
export function useChatThreadAsk(agentId: string, messages: readonly string[]): ChatThreadAskRead {
  const { rows, read } = useManagerAskRowsRead(agentId);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const row = useMemo(
    () =>
      messages
        .map((id) => rows.get(id))
        .find((each) => each !== undefined && asksReader(each, readerId)),
    [rows, messages, readerId],
  );

  const { listed } = useInboxThread(row?.id);

  // Note that the ask is still read while the Manager's Inbox or the ask's own thread is, so the box standing is never recorded as the chat's on the way to an ask.
  if (!read || (row !== undefined && listed === undefined))
    return { ask: undefined, reading: true };

  if (row === undefined || listed === undefined) return { ask: undefined, reading: false };

  return {
    ask:
      chatAskOf(listed.item, readerId)?.kind === CHAT_ASK.READER ? { listed, readerId } : undefined,
    reading: false,
  };
}

/**
 * The Resolve of each message of the Manager `agentId`'s chat that carries
 * one of its own Inbox items still open, keyed by the message's id, as the
 * panel's message menus offer it (`useMessageResolve`): the item resolved
 * without an answer as the thread's own Resolve does, with Undo
 * (`useInboxActs`' `resolve`), so the Manager hears it was resolved
 * unanswered. None for a message that carries none open, or for any other
 * agent where `agentId` is none. Note that each message resolves its own
 * item alone, so a thread holding several open asks keeps the rest.
 */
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
