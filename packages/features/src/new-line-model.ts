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
  readonly wroteAt?: number | undefined;
}

export type NewLine = Pick<NewLineMessage, "id" | "at"> | null;

export interface NewLineMark {
  readonly unread: boolean;
  readonly readThrough: number | null;
}

export interface NewLineHolds {
  readonly line: (
    key: string,
    ready: boolean,
    fresh: NewLine,
    wroteThrough: number | undefined,
  ) => NewLine;
  readonly move: (key: string, line: NewLine) => void;
}

function lineAt(message: NewLineMessage | undefined): NewLine {
  return message === undefined ? null : { id: message.id, at: message.at };
}

export function wroteThroughOf(
  messages: readonly NewLineMessage[],
  wroteAt?: number | undefined,
): number | undefined {
  const wrote = messages.flatMap((message) => (message.own ? [message.at] : []));
  const latest = Math.max(...wrote, wroteAt ?? Number.NEGATIVE_INFINITY);

  return Number.isFinite(latest) ? latest : undefined;
}

export function threadWroteThrough({ root, replies, wroteAt }: NewLineThread): number | undefined {
  return wroteThroughOf(root === undefined ? replies : [root, ...replies], wroteAt);
}

export function landedBelowWrote<Line extends NonNullable<NewLine>>(
  line: Line | undefined,
  wroteThrough: number | undefined,
): Line | undefined {
  return line === undefined || wroteBelow(line, wroteThrough) ? undefined : line;
}

export function newLineBelowWrote(line: NewLine, thread: NewLineThread): NewLine {
  const wrote = threadWroteThrough(thread);

  if (line === null || wrote === undefined || line.at > wrote) return line;

  return lineAt(thread.replies.find((reply) => !reply.own && reply.at > wrote));
}

function markedNewLineOf(thread: NewLineThread): NewLine {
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

export function newLineOf(thread: NewLineThread): NewLine {
  return newLineBelowWrote(markedNewLineOf(thread), thread);
}

function rootIsNew({ root, unread, readThrough }: NewLineThread): boolean {
  if (!unread || root === undefined || root.own) return false;

  return readThrough === null || (readThrough !== undefined && root.at > readThrough);
}

export function cardNewLineOf(thread: NewLineThread): NewLine {
  return newLineBelowWrote(
    rootIsNew(thread) ? lineAt(thread.root) : markedNewLineOf(thread),
    thread,
  );
}

export function cardNewFrom(
  root: Pick<NewLineMessage, "id"> | undefined,
  replies: readonly Pick<NewLineMessage, "id" | "at">[],
  line: NewLine,
): number | undefined {
  if (line === null) return undefined;

  if (line.id === root?.id) return 0;
  const at = newLineAt(replies, line);

  return at === undefined ? undefined : at + (root === undefined ? 0 : 1);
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

function wroteBelow(line: NonNullable<NewLine>, wroteThrough: number | undefined): boolean {
  return wroteThrough !== undefined && line.at <= wroteThrough;
}

export function newLineHolds(): NewLineHolds {
  const held = new Map<string, NewLine>();

  return {
    line: (key, ready, fresh, wroteThrough) => {
      const line = held.get(key);

      if (line !== undefined && (line === null || !wroteBelow(line, wroteThrough))) return line;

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
