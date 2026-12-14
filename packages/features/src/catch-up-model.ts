import {
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
  inboxThreadRunStart,
} from "./inbox-wire.js";

export const CATCH_UP_WORDS = {
  TITLE: "Catch up",
  SKIP: "Skip",
  SKIP_DETAIL: "for now",
  UNDO: "Undo",
  DONE: "Done",
  CAUGHT_UP: "All caught up",
  OPEN_THREAD: "Open thread",
} as const;

export interface CatchUpTally {
  readonly done: number;
  readonly skipped: number;
}

function readersOwn(message: InboxMessage, readerId: string | undefined): boolean {
  return (
    readerId !== undefined &&
    message.author === INBOX_MESSAGE_AUTHOR.MEMBER &&
    message.member?.userId === readerId
  );
}

export function catchUpNewFrom(
  item: Pick<InboxItem, "thread" | "unread" | "readThrough">,
  readerId: string | undefined,
): string | undefined {
  if (item.unread !== true) return undefined;
  const { readThrough } = item;
  const thread = item.thread ?? [];

  const first = thread.find(
    (message) =>
      (readThrough === undefined || message.createdAt > readThrough) &&
      !readersOwn(message, readerId),
  );

  return first === undefined || first === inboxThreadRunStart(thread) ? undefined : first.id;
}

export function catchUpTally({ done, skipped }: CatchUpTally): string | undefined {
  const parts = [
    ...(done > 0 ? [`${done} done`] : []),
    ...(skipped > 0 ? [`${skipped} skipped`] : []),
  ];

  return parts.length === 0 ? undefined : `${parts.join(" · ")}.`;
}

export function catchUpOnWords(count: number): string {
  return `Catch up on ${count}`;
}
