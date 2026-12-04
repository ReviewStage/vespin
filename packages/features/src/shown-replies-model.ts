export interface ShownReply {
  readonly id: string;
}

interface ShownCount {
  readonly count: number;
  readonly partial: boolean;
}

export interface ShownHolds {
  readonly shown: <Reply extends ShownReply>(
    key: string,
    ready: boolean,
    replies: readonly Reply[],
    how: ShownCount,
  ) => readonly Reply[];
}

function heldOn<Reply extends ShownReply>(
  held: readonly Reply[],
  replies: readonly Reply[],
  partial: boolean,
): readonly Reply[] {
  const heldIds = new Set(held.map((reply) => reply.id));
  const readIds = new Set(replies.map((reply) => reply.id));
  const first = replies.findIndex((reply) => heldIds.has(reply.id));

  if (held.length === 0 || first < 0) return partial ? [...held, ...replies] : replies;

  const drawn: Reply[] = [];
  let at = first;

  for (const reply of held) {
    if (!readIds.has(reply.id)) {
      if (partial) drawn.push(reply);

      continue;
    }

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

function sameReplies(one: readonly ShownReply[], other: readonly ShownReply[]): boolean {
  return one.length === other.length && one.every((reply, at) => reply === other[at]);
}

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
      const drawn = was !== undefined && sameReplies(was, fresh) ? was : fresh;

      if (was !== undefined || ready) held.set(key, drawn);

      return drawn;
    },
  };
}
