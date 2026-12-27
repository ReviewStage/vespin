import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useSteadyDoor } from "../steady-door.js";

interface PageAsk {
  readonly pageId: string;
}

const ASK_LASTS_MS = 15_000;

function heldAsks<A>(subjectOf: (ask: A) => string) {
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
    use: (subjects: readonly string[]): A | undefined => {
      const now = () =>
        asked !== undefined && subjects.includes(subjectOf(asked)) ? asked : undefined;

      return useSyncExternalStore(listen, now, now);
    },
  };
}

export function useAnsweredAsk<A>(
  ask: A | undefined,
  settle: (ask: A) => void,
  ready: boolean,
  handle: (ask: A) => void,
): void {
  const answer = useSteadyDoor((asked: A) => {
    handle(asked);
    settle(asked);
  });

  useLayoutEffect(() => {
    if (ask !== undefined && ready) answer(ask);
  }, [ask, ready, answer]);
}

export interface PageSectionAsk extends PageAsk {
  readonly anchor: string;
}

const sections = heldAsks<PageSectionAsk>((ask) => ask.pageId);

export function askPageSection(pageId: string, anchor: string): void {
  sections.ask({ pageId, anchor });
}

export function settlePageSection(ask: PageSectionAsk): void {
  sections.settle(ask);
}

export function usePageSectionAsk(pageId: string): PageSectionAsk | undefined {
  return sections.use([pageId]);
}

interface PageCommentAsk extends PageAsk {
  readonly threadId: string;
}

const comments = heldAsks<PageCommentAsk>((ask) => ask.pageId);

export function askPageComment(pageId: string, threadId: string): void {
  comments.ask({ pageId, threadId });
}

export function settlePageComment(ask: PageCommentAsk): void {
  comments.settle(ask);
}

export function usePageCommentAsk(pageId: string): PageCommentAsk | undefined {
  return comments.use([pageId]);
}

interface PictureCommentAsk {
  readonly mediaId: string;
  readonly threadId: string;
}

const pictures = heldAsks<PictureCommentAsk>((ask) => ask.mediaId);

export function askPictureComment(mediaId: string, threadId: string): void {
  pictures.ask({ mediaId, threadId });
}

export function settlePictureComment(ask: PictureCommentAsk): void {
  pictures.settle(ask);
}

export function usePictureCommentAsk(mediaId: string | undefined): PictureCommentAsk | undefined {
  return pictures.use(mediaId === undefined ? [] : [mediaId]);
}

export function useOpenOnPictureAsk(
  mediaIds: readonly string[],
  open: (mediaId: string) => void,
): void {
  const asked = pictures.use(mediaIds);
  const opens = useSteadyDoor(open);

  useEffect(() => {
    if (asked !== undefined) opens(asked.mediaId);
  }, [asked, opens]);
}

interface PageVersionAsk extends PageAsk {
  readonly version: number;
}

const versions = heldAsks<PageVersionAsk>((ask) => ask.pageId);

export function askPageVersion(pageId: string, version: number): void {
  versions.ask({ pageId, version });
}

export function settlePageVersion(ask: PageVersionAsk): void {
  versions.settle(ask);
}

export function usePageVersionAsk(pageId: string): PageVersionAsk | undefined {
  return versions.use([pageId]);
}
