import { useEffect, useRef } from "react";

const heard = new Set<() => void>();

export function askInboxFeed(): void {
  for (const hear of heard) hear();
}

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
