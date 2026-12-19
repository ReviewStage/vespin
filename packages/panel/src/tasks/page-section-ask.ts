import { useSyncExternalStore } from "react";

interface PageAsk {
  readonly pageId: string;
}

const ASK_LASTS_MS = 15_000;

function pageAsks<A extends PageAsk>() {
  const readers = new Set<() => void>();
  let asked: A | undefined;

  const tell = (next: A | undefined) => {
    asked = next;

    for (const reader of readers) reader();
  };

  const listen = (reader: () => void) => {
    readers.add(reader);

    return () => readers.delete(reader);
  };

  const settle = (ask: A) => {
    if (asked === ask) tell(undefined);
  };

  return {
    ask: (ask: A) => {
      tell(ask);
      setTimeout(() => settle(ask), ASK_LASTS_MS);
    },
    settle,
    use: (pageId: string): A | undefined => {
      const now = () => (asked?.pageId === pageId ? asked : undefined);

      return useSyncExternalStore(listen, now, now);
    },
  };
}

export interface PageSectionAsk extends PageAsk {
  readonly anchor: string;
}

const sections = pageAsks<PageSectionAsk>();

export function askPageSection(pageId: string, anchor: string): void {
  sections.ask({ pageId, anchor });
}

export function settlePageSection(ask: PageSectionAsk): void {
  sections.settle(ask);
}

export function usePageSectionAsk(pageId: string): PageSectionAsk | undefined {
  return sections.use(pageId);
}

export interface PageCommentAsk extends PageAsk {
  readonly threadId: string;
}

const comments = pageAsks<PageCommentAsk>();

export function askPageComment(pageId: string, threadId: string): void {
  comments.ask({ pageId, threadId });
}

export function settlePageComment(ask: PageCommentAsk): void {
  comments.settle(ask);
}

export function usePageCommentAsk(pageId: string): PageCommentAsk | undefined {
  return comments.use(pageId);
}

export interface PageVersionAsk extends PageAsk {
  readonly version: number;
}

const versions = pageAsks<PageVersionAsk>();

export function askPageVersion(pageId: string, version: number): void {
  versions.ask({ pageId, version });
}

export function settlePageVersion(ask: PageVersionAsk): void {
  versions.settle(ask);
}

export function usePageVersionAsk(pageId: string): PageVersionAsk | undefined {
  return versions.use(pageId);
}
