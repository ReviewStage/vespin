// use-chat-reminders.tsx -- a Manager's chat and its threads' per-message reminders: each message's Remind me about this in its long press, and the mark on the message the reader's reminder came due on, as the panel's chat offers and marks them.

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

/** What a chat's messages offer and wear of the reader's reminders, and the picker sheet a time of their own is picked in, which the screen draws beside its rows. */
export interface ChatReminders {
  readonly groups: (item: MessageItem) => readonly LongPressGroup[];
  readonly reminded: (item: MessageItem) => MessageReminded | undefined;
  readonly sheet: ReactNode;
}

/** One message of the chat as the page holds it: its id, and its thread's root where it is a reply. */
interface ChatRow {
  readonly id: string;
  readonly threadRoot: string | null;
}

/** No message of the chat held yet. */
const NO_ROWS: readonly ChatRow[] = [];

/** The root of the thread a chat message stands in: the page's own where it is a thread's page, else the thread its line offers, else the message's own, a message being its own thread's root. */
function rootOf(item: Extract<MessageItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>, root?: string) {
  return root ?? item.thread?.root ?? item.place.row;
}

/**
 * The Manager's asks by the root of the thread each stands in: its own Inbox
 * items keyed by a message of its chat (`chatAskMessage`), read as its own
 * Inbox reads them, each under the root its message stands under.
 */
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

/**
 * The reminders of the Manager `agentId` names, over the messages its chat
 * holds (`chatMessages`, by `rows`), in the chat or on one thread's page
 * (`root`). Each message offers Remind me about this, which sets its
 * thread's one reminder on it (`AGENTS_REMIND_THREAD`), clearing the
 * reminders of the thread's asks as the feed's card does (`threadMenu`), and
 * the message it stands on offers Change reminder and Remove reminder, and
 * wears the reminder's mark once it came due, its × removing it, read each minute, however the
 * thread is read. Only a thread the reader's threads read carries offers one,
 * so a message no one replied to, one of a thread past the read's first page,
 * a line still on its way, and the greeting offer none.
 */
export function useChatReminders(input: {
  readonly agentId: string;
  readonly chatMessages: ReadonlySet<string> | undefined;
  /** The chat's messages the page holds, which say the thread each of the Manager's asks stands in. */
  readonly rows: readonly ChatRow[] | undefined;
  /** The thread's root, on a thread's own page; none in the chat. */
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

    // Where the reminder of the thread a held chat message stands in stands, and whether it stands on that message; none for any other line.
    const standingOn = (item: MessageItem) => {
      if (item.kind !== TRANSCRIPT_ITEM.SAID || chatMessages?.has(item.place.row) !== true) {
        return undefined;
      }

      const rootId = rootOf(item, root);
      const thread = threads.get(rootId);

      // Note that a message of a thread the read does not carry offers none, since no read would show the reminder set there.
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

        // Note that the mark's × removes the thread's own reminder alone, an ask's still ahead standing.
        const thread = { agentId, rootId: on.rootId, remindAt: on.remindAt, asks: on.asks };

        return { at: on.dueAt, onRemove: removeDue({ itemIds: [], thread }).onPress };
      },
    } satisfies Omit<ChatReminders, "sheet">;
  }, [page, groups, rows, agentId, chatMessages, root, messageMenu, removeDue, now]);

  return { ...reads, sheet };
}
