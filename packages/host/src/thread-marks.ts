import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { READ_MARK, type ReadMark, unreadThroughOf } from "@repo/features/read-mark";

export interface ThreadMarkPress {
  readonly agentId: string;
  readonly thread: string;
  readonly readMark: ReadMark;
  readonly unreadFrom?: { readonly messageId: string; readonly sentAt: number } | undefined;
}

export interface ThreadReminderPress {
  readonly agentId: string;
  readonly thread: string;
  readonly until: number | null;
  readonly messageId?: string | undefined;
}

type MarkedThread = Pick<
  ManagerThreadView,
  | "readThrough"
  | "markedUnread"
  | "unread"
  | "mentionsUnread"
  | "remindAt"
  | "remindThrough"
  | "remindMessageId"
>;

function readMoved<Thread extends MarkedThread>(held: Thread): Omit<Thread, "mentionsUnread"> {
  const { mentionsUnread: _mentionsUnread, ...moved } = held;

  return moved;
}

export function threadMarked<Thread extends MarkedThread>(
  held: Thread,
  { readMark, unreadFrom }: ThreadMarkPress,
  now: number,
) {
  const readThrough = Math.max(held.readThrough ?? now, now);

  switch (readMark) {
    case READ_MARK.READ:
      return { ...readMoved(held), readThrough, markedUnread: false, unread: false };
    case READ_MARK.SEEN:
      return { ...readMoved(held), readThrough, unread: held.markedUnread };
    case READ_MARK.UNREAD:
      return unreadFrom === undefined
        ? held
        : {
            ...readMoved(held),
            readThrough: unreadThroughOf(unreadFrom.sentAt),
            markedUnread: true,
            unread: true,
          };
  }
}

export function threadReminded<Thread extends MarkedThread>(
  held: Thread,
  { until, messageId }: ThreadReminderPress,
) {
  return {
    ...held,
    remindAt: until,
    remindThrough: null,
    remindMessageId: until === null ? null : (messageId ?? null),
  };
}
