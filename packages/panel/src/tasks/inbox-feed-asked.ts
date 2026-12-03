/**
 * inbox-feed-asked.ts -- the reader pressing the Inbox while it already stands, which brings the Inbox feed up to date.
 *
 * The Inbox's door (`useInboxDoor`) tells it here, and the feed standing
 * shown hears it, so neither reaches into the other: the door knows only
 * that the Inbox stood, and the feed only that it was asked again.
 */

import { useEffect, useRef } from "react";

const heard = new Set<() => void>();

/** Tells the feed standing shown that the reader pressed the Inbox again. */
export function askInboxFeed(): void {
  for (const hear of heard) hear();
}

/** Calls `onAsked` each time the reader presses the Inbox again, while it is given. */
export function useInboxFeedAsked(onAsked: (() => void) | undefined): void {
  const latest = useRef(onAsked);
  latest.current = onAsked;
  const listens = onAsked !== undefined;

  useEffect(() => {
    if (!listens) return undefined;
    const hear = () => latest.current?.();
    heard.add(hear);

    return () => {
      heard.delete(hear);
    };
  }, [listens]);
}
