import { useSyncExternalStore } from "react";

export interface PageSectionAsk {
  readonly pageId: string;
  readonly anchor: string;
}

const readers = new Set<() => void>();
let asked: PageSectionAsk | undefined;

function tell(next: PageSectionAsk | undefined): void {
  asked = next;

  for (const reader of readers) reader();
}

function listen(reader: () => void): () => void {
  readers.add(reader);

  return () => readers.delete(reader);
}

const ASK_LASTS_MS = 15_000;

export function askPageSection(pageId: string, anchor: string): void {
  const ask = { pageId, anchor };
  tell(ask);
  setTimeout(() => settlePageSection(ask), ASK_LASTS_MS);
}

export function settlePageSection(ask: PageSectionAsk): void {
  if (asked === ask) tell(undefined);
}

export function usePageSectionAsk(pageId: string): PageSectionAsk | undefined {
  const now = () => (asked?.pageId === pageId ? asked : undefined);

  return useSyncExternalStore(listen, now, now);
}
