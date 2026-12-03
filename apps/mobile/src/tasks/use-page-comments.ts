import { COMMENT_NOTE, commentRefusalNote } from "@repo/features/description-comment-notes";
import {
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { PageMark } from "@repo/features/page-pick";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz, NOTICE_KIND, useFailureNotices } from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { type Href, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import {
  type AttachedPictures,
  type HeldPicture,
  useAttachedPictures,
} from "../use-attached-pictures.js";
import { useWrite } from "../use-write.js";
import { type SentReply, sameSend, threadOpen } from "./use-comments.js";

export interface PageElement {
  readonly path: string;
  readonly quote: string;
  readonly section: string;
}

export interface PageSpot {
  readonly pageId: string;
  readonly version: number;
  readonly element: PageElement | undefined;
}

interface SentStart extends SentReply {
  readonly threadId: string;
}

interface PageDraft {
  readonly words: string;
  readonly pictures: readonly HeldPicture[];
  readonly sent: SentStart | undefined;
  readonly note?: string | undefined;
}

const WHOLE_PAGE = "";

const pageDrafts = new Map<string, Map<string, Map<string, PageDraft>>>();

const standingPageThreads = new Map<string, (to: Href) => void>();

const openingPageThreads = new Set<string>();

const earlyPageRefusals = new Map<string, Href>();

let wasSignedIn = false;

let signOuts = 0;

function followPageDraftsAccount(signedIn: boolean): void {
  if (wasSignedIn && !signedIn) {
    pageDrafts.clear();
    openingPageThreads.clear();
    earlyPageRefusals.clear();
    signOuts += 1;
  }

  wasSignedIn = signedIn;
}

export function usePageDraftsSignOut(signedIn: boolean): void {
  useEffect(() => followPageDraftsAccount(signedIn), [signedIn]);
}

export function useStandingPageThread(threadId: string | undefined, standing: boolean): void {
  const router = useRouter();

  useEffect(() => {
    if (threadId === undefined || !standing) return;
    const reopen = (to: Href) => router.replace(to);
    standingPageThreads.set(threadId, reopen);
    openingPageThreads.delete(threadId);
    const early = earlyPageRefusals.get(threadId);

    if (early !== undefined) {
      earlyPageRefusals.delete(threadId);
      reopen(early);
    }

    return () => {
      standingPageThreads.delete(threadId);
    };
  }, [threadId, standing, router]);
}

function draftOf(spot: PageSpot): PageDraft | undefined {
  return pageDrafts
    .get(spot.pageId)
    ?.get(spot.element?.path ?? WHOLE_PAGE)
    ?.get(spot.element?.quote ?? WHOLE_PAGE);
}

function keepDraft(spot: PageSpot, draft: PageDraft | undefined): void {
  const path = spot.element?.path ?? WHOLE_PAGE;
  const quote = spot.element?.quote ?? WHOLE_PAGE;
  const paths = pageDrafts.get(spot.pageId) ?? new Map<string, Map<string, PageDraft>>();
  const quotes = paths.get(path) ?? new Map<string, PageDraft>();

  const empty =
    draft === undefined ||
    (draft.words === "" && draft.pictures.length === 0 && draft.sent === undefined);

  if (empty) quotes.delete(quote);
  else quotes.set(quote, draft);

  if (quotes.size === 0) paths.delete(path);
  else paths.set(path, quotes);

  if (paths.size === 0) pageDrafts.delete(spot.pageId);
  else pageDrafts.set(spot.pageId, paths);
}

export function pageMarks(threads: readonly DescriptionCommentThread[]): readonly PageMark[] {
  const marked = new Map<string, { whole: boolean; words: Set<string> }>();

  for (const thread of threads) {
    const path = thread.page?.element;

    if (path === undefined || !threadOpen(thread)) continue;
    const on = marked.get(path) ?? { whole: false, words: new Set<string>() };
    marked.set(path, on);

    if (thread.scope === DESCRIPTION_COMMENT_SCOPE.WORDS) on.words.add(thread.quote);
    else on.whole = true;
  }

  return [...marked].flatMap(([path, { whole, words }]) => [
    ...(whole ? [{ path }] : []),
    ...[...words].map((each) => ({ path, words: each })),
  ]);
}

export function threadsOn(
  threads: readonly DescriptionCommentThread[],
  path: string,
): readonly DescriptionCommentThread[] {
  return threads.filter((thread) => thread.page?.element === path && threadOpen(thread));
}

export interface PageCommentStart {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pictures: AttachedPictures;
  readonly sendable: boolean;
  readonly send: (typed: string) => string | undefined;
  readonly note: string | undefined;
}

export function usePageCommentStart(taskId: string, spot: PageSpot, field: Href): PageCommentStart {
  const acts = useHostActs();
  const write = useWrite();
  const notices = useFailureNotices();
  const [words, setLocal] = useState(() => draftOf(spot)?.words ?? "");
  const [note, setNote] = useState(() => draftOf(spot)?.note);
  const inFlight = useRef(false);

  const pictures = useAttachedPictures(setNote, undefined, undefined, {
    held: draftOf(spot)?.pictures ?? [],
    keep: (held) => {
      const was = draftOf(spot);
      keepDraft(spot, { ...was, words: was?.words ?? "", pictures: held, sent: was?.sent });
    },
  });

  return useMemo(() => {
    const onWords = (next: string) => {
      setLocal(next);
      const was = draftOf(spot);
      keepDraft(spot, { ...was, words: next, pictures: was?.pictures ?? [], sent: was?.sent });
    };

    const send = (typed: string): string | undefined => {
      const kept = typed.trim();

      if (kept === "" || inFlight.current || pictures.reading) return undefined;

      if (pictures.refusal !== undefined) {
        setNote(pictures.refusal);
        buzz(BUZZ.WARNING);

        return undefined;
      }

      inFlight.current = true;
      const files = pictures.files ?? [];
      const was = draftOf(spot)?.sent;
      const repeated = sameSend(was, kept, files) ? was : undefined;
      const carried = pictures.take();

      const start: SentStart = {
        words: kept,
        files,
        key: repeated?.key ?? randomUUID(),
        threadId: repeated?.threadId ?? randomUUID(),
      };

      keepDraft(spot, undefined);
      const sentUnder = signOuts;
      earlyPageRefusals.delete(start.threadId);
      openingPageThreads.add(start.threadId);
      const { element } = spot;

      void write(
        () =>
          acts[ACT_KIND.TASKS_COMMENT_START]({
            taskId,
            start: {
              id: start.threadId,
              clientKey: start.key,
              page: { id: spot.pageId, version: spot.version },
              ...(element === undefined ? undefined : { element: { ...element, words: true } }),
              words: kept,
              attachments: [...files],
            },
          }),
        {
          refused: (answer) =>
            "thread" in answer
              ? undefined
              : "refused" in answer
                ? commentRefusalNote(answer.refused)
                : COMMENT_NOTE.NOT_POSTED,
          unanswered: COMMENT_NOTE.NOT_POSTED,
          inPlace: (why, noticed) => {
            const since = draftOf(spot);

            if (
              sentUnder === signOuts &&
              (since?.words ?? "").trim() === "" &&
              (since?.pictures.length ?? 0) === 0
            ) {
              keepDraft(spot, { words: kept, pictures: carried, sent: start, note: why });
            }

            const reopen =
              sentUnder === signOuts ? standingPageThreads.get(start.threadId) : undefined;

            if (reopen !== undefined) reopen(field);
            else if (sentUnder === signOuts && openingPageThreads.delete(start.threadId)) {
              earlyPageRefusals.set(start.threadId, field);
            } else if (!noticed) notices.say({ kind: NOTICE_KIND.REFUSED, words: why });
          },
          went: BUZZ.SUCCESS,
        },
      ).finally(() => {
        inFlight.current = false;
      });

      return start.threadId;
    };

    return {
      words,
      onWords,
      pictures,
      sendable: words.trim() !== "" && !pictures.reading,
      send,
      note,
    };
  }, [acts, write, notices, taskId, spot, field, words, note, pictures]);
}
