import { threadUnread } from "@repo/features/description-comment-model";
import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import { useState } from "react";

const NO_HELD: ReadonlySet<string> = new Set();

export function useHeldUnread(
  threads: readonly DescriptionCommentThread[],
  me: string | undefined,
  holding: boolean,
): ReadonlySet<string> {
  const [held, setHeld] = useState(NO_HELD);

  if (!holding || me === undefined) {
    if (held !== NO_HELD) setHeld(NO_HELD);

    return NO_HELD;
  }

  const fresh = threads.filter(
    (thread) => !held.has(thread.id) && threadUnread(thread, me) === true,
  );

  if (fresh.length === 0) return held;
  const next = new Set([...held, ...fresh.map((thread) => thread.id)]);
  setHeld(next);

  return next;
}
