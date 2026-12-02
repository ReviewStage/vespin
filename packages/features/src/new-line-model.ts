/**
 * new-line-model.ts -- where New stands in a thread a reader views, as Slack's New line stands: over the first message new to them as the view opened, held there while the view stays open, their mark moving on beneath it and what lands meanwhile falling below it.
 *
 * Every client draws a thread's New from here: the panel's and the iPhone's
 * Inbox feed cards, and a task agent's Inbox thread drawn whole in its own
 * tab. A view weighs where New stands now (`newLineOf`), from the reader's
 * mark, as it first stands for the reader to see, and keeps that line
 * (`newLineHolds`) until it goes; each draw then places the held line among
 * the replies it shows (`newLineAt`). So a thread read while it stands keeps
 * its New, its counts dropping at once, and a reply landing meanwhile stands
 * under the line and draws no second one; the view opened again weighs it
 * afresh.
 *
 * A Manager's chat thread keeps a mark (`readThrough`), and New stands over
 * the first reply someone else sent after it, never where its root itself is
 * new, since then the whole thread is; one with no mark of its own (null) is
 * unread from its replies alone, its root read with its chat, and New stands
 * over its first reply someone else sent. An
 * Inbox item keeps only whether it is unread, and New stands over its newest
 * reply someone else sent while it is. Where the first new reply is one the
 * view folds or does not hold, New stands over every reply it shows, since
 * each came after it.
 *
 * A Manager's thread drawn whole in a pane of its own, the panel's thread tab
 * and the iPhone's thread page, weighs New over its replies alone
 * (`paneNewLineOf`): the pane draws its root apart above every reply, and a
 * mark set just before the root, as Mark as unread on it sets one, reads
 * every reply after it new. Its replies are every one the reads it draws
 * from hold, since the threads read may carry a reply the chat's own read
 * has yet to deliver.
 *
 * It reads no DOM and no React, so the panel and the iPhone hold New alike.
 */

/** What New weighs of a message: its id, when it was sent, and whether the reader sent it. */
export interface NewLineMessage {
  readonly id: string;
  readonly at: number;
  readonly own: boolean;
}

/** A thread as New is weighed over it. */
export interface NewLineThread {
  /** Its first message; none where the read holds only its latest. */
  readonly root: NewLineMessage | undefined;
  /** The replies the view holds, the oldest first: every one, or only the latest. */
  readonly replies: readonly NewLineMessage[];
  /** How many replies the thread holds in all, those the view does not hold among them; none where the read does not say. */
  readonly replyCount?: number | undefined;
  /** Whether a message of the thread itself is new to the reader, never a reminder of theirs come due, which reads no reply new. */
  readonly unread: boolean;
  /** The instant the reader read the thread through, null where they keep no mark of it of its own; none where the thread keeps no such mark at all, as an Inbox item keeps only whether it is unread. */
  readonly readThrough?: number | null | undefined;
}

/** Where New stands in a view: over the message by its id and when it was sent, or nowhere. */
export type NewLine = Pick<NewLineMessage, "id" | "at"> | null;

/** The reader's own mark of a Manager's thread, as the threads read carries it: whether a reply of it is new to them, and the instant they read it through, null where they keep no mark of it of its own. */
export interface NewLineMark {
  readonly unread: boolean;
  readonly readThrough: number | null;
}

/** The lines a view holds while it stays open, each by the key of the thread it stands in. */
export interface NewLineHolds {
  /** The line held for `key`, else `fresh`, held from now on where `ready` says the thread stands for the reader to see. */
  readonly line: (key: string, ready: boolean, fresh: NewLine) => NewLine;
}

/** A message as a line names it. */
function lineAt(message: NewLineMessage | undefined): NewLine {
  return message === undefined ? null : { id: message.id, at: message.at };
}

/** Where New stands in `thread` now, by the reader's mark (the module's head). */
export function newLineOf(thread: NewLineThread): NewLine {
  const { root, replies, replyCount, unread, readThrough } = thread;

  if (!unread) return null;
  const others = replies.filter((reply) => !reply.own);
  // Note that a reply the view does not hold is older than every one it holds, so New over the first held stands over every reply drawn.
  const unheld = replyCount !== undefined && replyCount > replies.length;

  if (readThrough === undefined) return lineAt(others.at(-1));

  // Note that a thread with no mark of its own is unread from its replies alone, its root read with the chat, so New stands over the first reply someone else sent that the view holds, folded or not, and over every one drawn only where it holds none of theirs but not every reply.
  if (readThrough === null) return lineAt(others[0] ?? (unheld ? replies[0] : undefined));

  if (root !== undefined && root.at > readThrough) return null;
  const first = others.find((reply) => reply.at > readThrough);

  if (first !== undefined) return lineAt(first);

  // Note that a thread unread past every reply the view holds is new in one it does not.
  return unheld ? lineAt(replies[0]) : null;
}

/** The place among `shown`, the replies a view draws, oldest first, New stands before: the line's own reply, else the first where its reply stands folded before them all; none where New stands nowhere among them. */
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

/** A view's held lines (`NewLineHolds`), none yet: each taken the first time its thread is `ready`, and kept while the holds stand. */
export function newLineHolds(): NewLineHolds {
  const held = new Map<string, NewLine>();

  return {
    line: (key, ready, fresh) => {
      const line = held.get(key);

      if (line !== undefined) return line;

      if (ready) held.set(key, fresh);

      return fresh;
    },
  };
}

/** Where New stands in a Manager's thread drawn whole in a pane of its own, by the reader's `mark`: over its replies alone, every one any of `reads` holds, each read's oldest first (the module's head). */
export function paneNewLineOf(
  reads: readonly (readonly NewLineMessage[])[],
  mark: NewLineMark,
): NewLine {
  const byId = new Map(reads.flat().map((reply) => [reply.id, reply] as const));
  const replies = [...byId.values()].toSorted((a, b) => a.at - b.at);

  // Note that the root is left out, since the pane draws it apart, and a mark set just before it reads every reply new, where its own check would read none.
  return newLineOf({ root: undefined, replies, ...mark });
}
