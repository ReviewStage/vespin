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
export interface ShownCount {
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

/** The replies drawn from `held`, the last drawn, and `replies`, the read now: from the first held the read still carries, and, where it carries only the latest (`partial`), the held ones before it that it let go, where they stood. */
function heldOn<Reply extends ShownReply>(
  held: readonly Reply[],
  replies: readonly Reply[],
  partial: boolean,
): readonly Reply[] {
  const read = new Map(replies.map((reply, at) => [reply.id, at] as const));
  const still = held.findIndex((reply) => read.has(reply.id));
  const from = read.get(held[still]?.id ?? "");
  const letGo = partial ? held.slice(0, still < 0 ? held.length : still) : [];

  // Note that the read's own copy of a reply stands for the held one, so an edit or a reaction is drawn, and that a view that held no reply draws every one, since each landed after it first stood.
  return held.length === 0 || from === undefined
    ? [...letGo, ...replies]
    : [...letGo, ...replies.slice(from)];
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
      const drawn = was === undefined ? replies.slice(-count) : heldOn(was, replies, partial);

      if (was !== undefined || ready) held.set(key, drawn);

      return drawn;
    },
  };
}
