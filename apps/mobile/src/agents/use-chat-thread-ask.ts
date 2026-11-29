// use-chat-thread-ask.ts -- the Manager's ask standing in one of its chat's threads that waits on the reader, read as its Inbox thread, which the thread's box answers.

import type { InboxRow } from "@repo/features/inbox-digest";
import { knownAsk, readersItem } from "@repo/features/inbox-list-model";
import { INBOX_STATUS, openAskOf } from "@repo/features/inbox-wire";
import { CHAT_ASK, chatAskMessage, chatAskOf } from "@repo/features/manager-chat-ask";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { type InboxThreadHeld, useInboxThread } from "../inbox/use-inbox.js";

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
 * The open ask of the Manager `agentId` that stands on one of `messages`,
 * the thread's root and replies by id, the newest first, and waits on the
 * reader, as its Inbox thread, by the rule the panel's chat reads it by
 * (`readerAskOf`): the newest of the thread's messages that carries an item
 * of the Manager's own, keyed by its id, open and the reader's. None where
 * no such ask stands. Note that the Manager's items are read as its own
 * Inbox reads them, in every workspace and through no scope, so an ask in
 * another workspace than the one the phone stands in, or one put off with a
 * reminder, still stands in its thread's box; the one found is then read
 * whole for its ask.
 */
export function useChatThreadAsk(
  agentId: string,
  messages: readonly string[],
): { readonly listed: InboxThreadHeld; readonly readerId: string | undefined } | undefined {
  const reach = useMemo((): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId }), [agentId]);
  const { groups } = useInboxGroupsRead(undefined, reach);

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });

  const row = useMemo(() => {
    const byMessage = new Map<string, InboxRow>();

    for (const group of groups) {
      for (const item of group.items) {
        const message = item.agentId === agentId ? chatAskMessage(item) : undefined;

        if (message !== undefined && asksReader(item, readerId)) byMessage.set(message, item);
      }
    }

    return messages.map((id) => byMessage.get(id)).find((each) => each !== undefined);
  }, [groups, agentId, messages, readerId]);

  const { listed } = useInboxThread(row?.id);

  if (row === undefined || listed === undefined) return undefined;

  return chatAskOf(listed.item, readerId)?.kind === CHAT_ASK.READER
    ? { listed, readerId }
    : undefined;
}
