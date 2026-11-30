/**
 * shown-replies-model.ts -- which replies a card of a feed draws while the feed stays open: the latest few as it first stood for the reader, and every reply landing after them, so a reply landing only adds under what the reader sees.
 *
 * A feed's card draws its thread's latest replies and folds the rest under
 * "N earlier replies". Weighed afresh on each draw, a reply landing would
 * fold the oldest drawn one away as it adds itself under the others, moving
 * every reply between them up under the reader. So a view holds what a card
 * drew (`shownHolds`) from the first draw it stood for the reader to see,
 * and each draw after starts from the first reply held, laying every reply
 * after it in under it, until the view goes; the view opened again weighs
 * the latest afresh, as New is held (`new-line-model.ts`).
 *
 * A read may carry only a thread's latest replies, as the Manager threads
 * read does (`partial`), so a reply held may drop out of it as one lands;
 * the view keeps its last copy and draws it where it stood. Note that a
 * reply deleted while it stands outside such a read is drawn on until the
 * view goes, since the read says nothing of it; a read of every reply drops
 * a held reply it no longer carries, which was deleted.
 *
 * It reads no DOM and no React, so the panel and the iPhone hold a card's
 * replies alike.
 */

/** A reply as the holds know it: by its id alone, the rest being the view's. */
export interface ShownReply {
  readonly id: string;
}

/** How a card draws its replies: how many of the latest, and whether its read carries only the latest rather than every reply. */
interface ShownCount {
  readonly count: number;
  readonly partial: boolean;
}

/** The replies a view holds while it stays open, each by the key of the thread it stands in. */
export interface ShownHolds {
  /**
   * The replies of `replies`, the oldest first, the view draws for `key`:
   * the latest `count` until the thread first stands `ready` for the reader,
   * and from then on the first held and every reply after it.
   */
  readonly shown: <Reply extends ShownReply>(
    key: string,
    ready: boolean,
    replies: readonly Reply[],
    how: ShownCount,
  ) => readonly Reply[];
}

/**
 * The replies drawn from `held`, the last drawn, and `replies`, the read now:
 * each held reply in its place, the read's copy where it carries one, and
 * where it carries only the latest (`partial`), the held copy of one it let
 * go; and each reply of the read from the first held it carries on that was
 * not held, laid in where it stands among them. Note that a reply the read
 * carries before the first held one is older than all of them, folded.
 */
function heldOn<Reply extends ShownReply>(
  held: readonly Reply[],
  replies: readonly Reply[],
  partial: boolean,
): readonly Reply[] {
  const heldIds = new Set(held.map((reply) => reply.id));
  const readIds = new Set(replies.map((reply) => reply.id));
  const first = replies.findIndex((reply) => heldIds.has(reply.id));

  // Note that a view that held no reply, or none the read still carries, draws every reply of the read after what it held, since each landed after it first stood.
  if (held.length === 0 || first < 0) return partial ? [...held, ...replies] : replies;

  const drawn: Reply[] = [];
  let at = first;

  for (const reply of held) {
    if (!readIds.has(reply.id)) {
      if (partial) drawn.push(reply);

      continue;
    }

    // Note that the read's replies up to this held one, new to the view, stand before it, and its own copy stands for it, so an edit or a reaction is drawn.
    while (at < replies.length && replies[at]?.id !== reply.id) {
      const laid = replies[at];

      if (laid !== undefined && !heldIds.has(laid.id)) drawn.push(laid);
      at += 1;
    }

    const own = replies[at];

    if (own !== undefined) drawn.push(own);
    at += 1;
  }

  return [...drawn, ...replies.slice(at).filter((reply) => !heldIds.has(reply.id))];
}

/** Whether `one` and `other` hold the very same replies, in the same order. */
function sameReplies(one: readonly ShownReply[], other: readonly ShownReply[]): boolean {
  return one.length === other.length && one.every((reply, at) => reply === other[at]);
}

/** A view's held replies (`ShownHolds`), none yet: each taken the first time its thread is `ready`, and moved on with each draw while the holds stand. */
export function shownHolds(): ShownHolds {
  const held = new Map<string, readonly ShownReply[]>();

  return {
    shown: <Reply extends ShownReply>(
      key: string,
      ready: boolean,
      replies: readonly Reply[],
      { count, partial }: ShownCount,
    ): readonly Reply[] => {
      // SAFETY: a key's replies are only ever held from the draws of that one card, whose replies are all of its one kind.
      const was = held.get(key) as readonly Reply[] | undefined;
      const fresh = was === undefined ? replies.slice(-count) : heldOn(was, replies, partial);
      // Note that a draw that changed nothing answers the very list it answered last, so what a view builds from it, such as the files it reads, stands still.
      const drawn = was !== undefined && sameReplies(was, fresh) ? was : fresh;

      if (was !== undefined || ready) held.set(key, drawn);

      return drawn;
    },
  };
}
