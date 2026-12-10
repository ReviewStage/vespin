import { LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import {
  type LongPressGroup,
  type MessageItem,
  type MessageReminded,
  TRANSCRIPT_ITEM,
} from "@repo/ui-native";
import { type ReactNode, useMemo } from "react";
import { useLater } from "../later/use-later.js";

export interface ChatReminders {
  readonly groups: (item: MessageItem) => readonly LongPressGroup[];
  readonly reminded: (item: MessageItem) => MessageReminded | undefined;
  readonly sheet: ReactNode;
}

export function useChatReminders(input: {
  readonly agentId: string;
  readonly chatMessages: ReadonlySet<string> | undefined;
}): ChatReminders {
  const { agentId, chatMessages } = input;
  const later = useLater();

  const reads = useMemo(() => {
    const subjectOf = (item: MessageItem): LaterSubject | undefined => {
      if (item.kind !== TRANSCRIPT_ITEM.SAID) return undefined;

      const { inbox } = item;

      if (inbox !== undefined)
        return { kind: LATER_SUBJECT.MESSAGE, itemId: inbox.itemId, messageId: inbox.messageId };

      return chatMessages?.has(item.place.row) === true
        ? { kind: LATER_SUBJECT.MESSAGE, agentId, chatId: item.place.row }
        : undefined;
    };

    return {
      groups: (item: MessageItem): readonly LongPressGroup[] => {
        const subject = subjectOf(item);

        return subject === undefined ? [] : [later.messageGroup(subject)];
      },
      reminded: (item: MessageItem) => {
        const subject = subjectOf(item);

        return subject === undefined ? undefined : later.marked(subject);
      },
    } satisfies Omit<ChatReminders, "sheet">;
  }, [agentId, chatMessages, later]);

  return { ...reads, sheet: later.sheet };
}
