export interface NewLineMessage {
  readonly id: string;
  readonly at: number;
  readonly own: boolean;
}

export interface NewLineThread {
  readonly root: NewLineMessage | undefined;
  readonly replies: readonly NewLineMessage[];
  readonly replyCount?: number | undefined;
  readonly unread: boolean;
  readonly readThrough?: number | null | undefined;
}

export type NewLine = Pick<NewLineMessage, "id" | "at"> | null;

export interface NewLineMark {
  readonly unread: boolean;
  readonly readThrough: number | null;
}

export interface NewLineReadMark {
  readonly readThrough: number | undefined;
  readonly markedUnread: boolean;
}

export interface NewLineHolds {
  readonly line: (key: string, ready: boolean, fresh: NewLine, mark?: NewLineReadMark) => NewLine;
  readonly move: (key: string, line: NewLine) => void;
}

function lineAt(message: NewLineMessage | undefined): NewLine {
  return message === undefined ? null : { id: message.id, at: message.at };
}

export function newLineOf(thread: NewLineThread): NewLine {
  const { root, replies, replyCount, unread, readThrough } = thread;

  if (!unread) return null;
  const others = replies.filter((reply) => !reply.own);
  const unheld = replyCount !== undefined && replyCount > replies.length;

  if (readThrough === undefined) return lineAt(others.at(-1));

  if (readThrough === null) return lineAt(others[0] ?? (unheld ? replies[0] : undefined));

  if (root !== undefined && root.at > readThrough) return null;
  const first = others.find((reply) => reply.at > readThrough);

  if (first !== undefined) return lineAt(first);

  return unheld ? lineAt(replies[0]) : null;
}

export function splittingReadThrough(
  messages: readonly Pick<NewLineMessage, "at">[],
  readThrough: number | undefined,
): number | undefined {
  return readThrough !== undefined && messages.some((message) => message.at > readThrough)
    ? readThrough
    : undefined;
}

export function newLineAt(
  shown: readonly Pick<NewLineMessage, "id" | "at">[],
  line: NewLine,
): number | undefined {
  if (line === null) return undefined;
  const at = shown.findIndex((reply) => reply.id === line.id);

  if (at >= 0) return at;
  const first = shown[0];

  return first !== undefined && first.at > line.at ? 0 : undefined;
}

function markedBack(was: NewLineReadMark, now: NewLineReadMark): boolean {
  if (now.markedUnread && !was.markedUnread) return true;

  if (was.readThrough === undefined) return false;

  return now.readThrough === undefined || now.readThrough < was.readThrough;
}

export function newLineHolds(): NewLineHolds {
  const held = new Map<string, NewLine>();
  const marks = new Map<string, NewLineReadMark>();

  return {
    line: (key, ready, fresh, mark) => {
      const line = held.get(key);
      const was = marks.get(key);

      if (mark !== undefined) marks.set(key, mark);

      const released =
        line === null && was !== undefined && mark !== undefined && markedBack(was, mark);

      if (line !== undefined && !released) return line;

      if (ready) held.set(key, fresh);

      return fresh;
    },
    move: (key, line) => {
      held.set(key, line);
    },
  };
}

export function paneNewLineOf(
  reads: readonly (readonly NewLineMessage[])[],
  mark: NewLineMark,
): NewLine {
  const byId = new Map(reads.flat().map((reply) => [reply.id, reply] as const));
  const replies = [...byId.values()].toSorted((a, b) => a.at - b.at);

  return newLineOf({ root: undefined, replies, ...mark });
}
