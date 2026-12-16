import { threadUnread } from "@repo/features/description-comment-model";
import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import { useState } from "react";

const NO_HELD: ReadonlySet<string> = new Set();

interface Held {
  readonly reader: string | undefined;
  readonly ids: ReadonlySet<string>;
}

const NONE_HELD: Held = { reader: undefined, ids: NO_HELD };

export function useHeldUnread(
  threads: readonly DescriptionCommentThread[],
  me: string | undefined,
  holding: boolean,
): ReadonlySet<string> {
  const [held, setHeld] = useState(NONE_HELD);

  if (!holding || me === undefined) {
    if (held !== NONE_HELD) setHeld(NONE_HELD);

    return NO_HELD;
  }

  const kept = held.reader === me ? held.ids : NO_HELD;

  const fresh = threads.filter(
    (thread) => !kept.has(thread.id) && threadUnread(thread, me) === true,
  );

  if (fresh.length === 0 && kept === held.ids) return kept;
  const ids = new Set([...kept, ...fresh.map((thread) => thread.id)]);
  setHeld({ reader: me, ids });

  return ids;
}
