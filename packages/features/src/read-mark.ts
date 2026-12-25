import { READ_MARK, type ReadMark } from "@repo/wire/tasks";

export { READ_MARK, type ReadMark, readMarkSchema } from "@repo/wire/tasks";

export interface ReadMarked {
  readonly readThrough?: number;
  readonly markedUnread?: boolean;
}

export function readMarkOf(row: ReadMarked): ReadMarked {
  return {
    ...(row.readThrough === undefined ? undefined : { readThrough: row.readThrough }),
    ...(row.markedUnread === undefined ? undefined : { markedUnread: row.markedUnread }),
  };
}

export function readsUnread(row: ReadMarked, newest: number): boolean {
  return row.markedUnread === true || (row.readThrough !== undefined && newest > row.readThrough);
}

export function markedAs(mark: ReadMark, standing: ReadMarked, now: number): ReadMarked {
  const readThrough = Math.max(standing.readThrough ?? now, now);

  switch (mark) {
    case READ_MARK.READ:
      return { readThrough, markedUnread: false };
    case READ_MARK.SEEN:
      return { readThrough };
    case READ_MARK.UNREAD:
      return { markedUnread: true };
  }
}

export function unreadThroughOf(sentAt: number): number {
  return sentAt - 1;
}
