import type { InboxRow } from "@repo/features/inbox-digest";
import { threadMessageReminder } from "@repo/features/inbox-feed-model";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import {
  type LongPressGroup,
  type MessageItem,
  type MessageReminded,
  TRANSCRIPT_ITEM,
  useMinute,
} from "@repo/ui-native";
import { type ReactNode, useMemo } from "react";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { useManagerThreads } from "../inbox/use-manager-threads.js";
import { useRemind } from "../screens/inbox-remind.js";

export interface ChatReminders {
  readonly groups: (item: MessageItem) => readonly LongPressGroup[];
  readonly reminded: (item: MessageItem) => MessageReminded | undefined;
  readonly sheet: ReactNode;
}

interface ChatRow {
  readonly id: string;
  readonly threadRoot: string | null;
}

const NO_ROWS: readonly ChatRow[] = [];

function rootOf(item: Extract<MessageItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>, root?: string) {
  return root ?? item.thread?.root ?? item.place.row;
}

function asksByRoot(
  agentId: string,
  groups: readonly { readonly items: readonly InboxRow[] }[],
  rows: readonly ChatRow[],
): ReadonlyMap<string, readonly InboxRow[]> {
  const roots = new Map(rows.map((row) => [row.id, row.threadRoot ?? row.id]));
  const asks = new Map<string, InboxRow[]>();

  for (const group of groups) {
    for (const item of group.items) {
      const message = item.agentId === agentId ? chatAskMessage(item) : undefined;
      const root = message === undefined ? undefined : (roots.get(message) ?? message);

      if (root !== undefined) asks.set(root, [...(asks.get(root) ?? []), item]);
    }
  }

  return asks;
}

export function useChatReminders(input: {
  readonly agentId: string;
  readonly chatMessages: ReadonlySet<string> | undefined;
  readonly rows: readonly ChatRow[] | undefined;
  readonly root?: string | undefined;
}): ChatReminders {
  const { agentId, chatMessages, rows = NO_ROWS, root } = input;
  const { messageMenu, removeDue, sheet } = useRemind();
  const { page } = useManagerThreads(chatMessages !== undefined);
  const reach = useMemo((): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId }), [agentId]);
  const { groups } = useInboxGroupsRead(undefined, reach);
  const now = useMinute();

  const reads = useMemo(() => {
    const threads = new Map(
      (page?.threads ?? [])
        .filter((thread) => thread.agentId === agentId)
        .map((thread) => [thread.rootId, thread]),
    );

    const asks = asksByRoot(agentId, groups, rows);

    const standingOn = (item: MessageItem) => {
      if (item.kind !== TRANSCRIPT_ITEM.SAID || chatMessages?.has(item.place.row) !== true) {
        return undefined;
      }

      const rootId = rootOf(item, root);
      const thread = threads.get(rootId);

      if (thread === undefined) return undefined;
      const standing = threadMessageReminder(thread, now);
      const remindAt = thread.remindAt ?? undefined;

      return {
        rootId,
        messageId: item.place.row,
        remindAt: remindAt !== undefined && remindAt > now ? remindAt : undefined,
        asks: asks.get(rootId) ?? [],
        holds: standing?.messageId === item.place.row,
        due: standing?.due === true,
        dueAt: standing?.at,
      };
    };

    return {
      groups: (item: MessageItem): readonly LongPressGroup[] => {
        const on = standingOn(item);

        if (on === undefined) return [];

        return [
          [
            messageMenu({
              thread: { agentId, rootId: on.rootId, remindAt: on.remindAt, asks: on.asks },
              messageId: on.messageId,
              holds: on.holds,
            }),
          ],
        ];
      },
      reminded: (item: MessageItem) => {
        const on = standingOn(item);

        if (on === undefined || !on.holds || !on.due) return undefined;

        const thread = { agentId, rootId: on.rootId, remindAt: on.remindAt, asks: on.asks };

        return { at: on.dueAt, onRemove: removeDue({ itemIds: [], thread }).onPress };
      },
    } satisfies Omit<ChatReminders, "sheet">;
  }, [page, groups, rows, agentId, chatMessages, root, messageMenu, removeDue, now]);

  return { ...reads, sheet };
}
