// use-chat-thread-reasons.ts -- what each thread of a Manager's chat says after its count, read by the panel's own rule: why it needs the reader, or where its asks stand.

import type { InboxRow } from "@repo/features/inbox-digest";
import { managerThreadReason, type ThreadReason } from "@repo/features/inbox-feed-model";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import type { ManagerChatView } from "@repo/features/manager-chat-view";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";

/** No thread's reason, before the chat is read. */
const NO_REASONS: ReadonlyMap<string, ThreadReason> = new Map();

/**
 * Each thread of the Manager `agentId`'s chat by its root's id, as `view`
 * holds it, with what its summary and the rule over its replies say after
 * their count (`managerThreadReason`): why it needs the reader, an ask of it
 * waiting on them, a mention of them, or a reminder come due, else where its
 * asks stand; a thread that says nothing is left out. Its asks are the
 * Manager's own Inbox items keyed by its messages, root and replies alike,
 * read as its own Inbox reads them, and its mark and reminder are its row
 * of the reader's Manager threads, as the panel's chat reads them.
 */
export function useChatThreadReasons(
  agentId: string,
  view: ManagerChatView | undefined,
): ReadonlyMap<string, ThreadReason> {
  const reach = useMemo((): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId }), [agentId]);
  const { groups } = useInboxGroupsRead(undefined, reach);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  // Note that the reader's threads are followed only on a Manager's chat, which alone draws a thread.
  const { page } = useManagerThreads(view !== undefined);
  const now = useMinute();

  return useMemo(() => {
    if (view === undefined) return NO_REASONS;

    const byMessage = new Map<string, InboxRow>();

    for (const group of groups) {
      for (const item of group.items) {
        const message = item.agentId === agentId ? chatAskMessage(item) : undefined;

        if (message !== undefined) byMessage.set(message, item);
      }
    }

    const roots = new Set([
      ...view.top.map((line) => line.message.threadRoot ?? line.message.id),
      ...view.threads.keys(),
    ]);

    const reasons = new Map<string, ThreadReason>();

    for (const root of roots) {
      const messages = [root, ...(view.threads.get(root) ?? []).map((line) => line.message.id)];

      const asks = messages.flatMap((id) => {
        const item = byMessage.get(id);

        return item === undefined ? [] : [item];
      });

      const thread = page?.threads.find((each) => each.agentId === agentId && each.rootId === root);
      const reason = managerThreadReason(thread, asks, readerId, now);

      if (reason !== undefined) reasons.set(root, reason);
    }

    return reasons;
  }, [view, groups, agentId, page, readerId, now]);
}
