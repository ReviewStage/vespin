import type { InboxRow } from "@repo/features/inbox-digest";
import { managerThreadReason, type ThreadReason } from "@repo/features/inbox-feed-model";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import type { ManagerChatView } from "@repo/features/manager-chat-view";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";

const NO_REASONS: ReadonlyMap<string, ThreadReason> = new Map();

export function useChatThreadReasons(
  agentId: string,
  view: ManagerChatView | undefined,
): ReadonlyMap<string, ThreadReason> {
  const reach = useMemo((): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId }), [agentId]);
  const { groups } = useInboxGroupsRead(undefined, reach);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const { page, standing } = useManagerThreads(view !== undefined);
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

    // Note that where the chat is read by its own messages, a root's summary names the replies an ask stands on, which no page of the chat holds.
    const asked = new Map(
      view.top.flatMap((line) =>
        line.message.thread === undefined ? [] : [[line.message.id, line.message.thread.asked]],
      ),
    );

    for (const root of roots) {
      const thread = page?.threads.find((each) => each.agentId === agentId && each.rootId === root);

      // Note that the reader's live threads hold the replies asks stand on as they are now, which a row's summary read before them names none of, so they join a summarized row's as its count's do (`fresherThreadSummary`).
      const fresh =
        asked.has(root) && standing === HELD_STANDING.LIVE
          ? [...(thread?.askedEarlier ?? []), ...(thread?.replies ?? [])]
          : [];

      const messages = [
        root,
        ...(view.threads.get(root) ?? []).map((line) => line.message.id),
        ...(asked.get(root) ?? []),
        ...fresh.map(({ id }) => id),
      ];

      const asks = [...new Set(messages)].flatMap((id) => {
        const item = byMessage.get(id);

        return item === undefined ? [] : [item];
      });

      const reason = managerThreadReason(thread, asks, readerId, now);

      if (reason !== undefined) reasons.set(root, reason);
    }

    return reasons;
  }, [view, groups, agentId, page, standing, readerId, now]);
}
