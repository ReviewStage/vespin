import { DESCRIPTION_COMMENT_BOUNDS } from "@repo/features/description-comment-wire";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, skipToken, useQueries, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useMediaCommentsContext } from "./media-comments-context.js";

const COUNTS_FRESH_MS = 30_000;

const COUNTS_UNANSWERED = new Error("The open comment counts went unanswered.");

export interface MediaCommentCount {
  readonly open: number;
  readonly unread: boolean;
}

const NO_COMMENTS: MediaCommentCount = { open: 0, unread: false };

interface CountAsk {
  readonly id: string;
  readonly answer: (count: MediaCommentCount) => void;
  readonly fail: () => void;
}

let asked: CountAsk[] = [];

function sendAsked(): void {
  const sent = asked;
  asked = [];

  for (let from = 0; from < sent.length; from += DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA) {
    const batch = sent.slice(from, from + DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA);
    const ids = [...new Set(batch.map((each) => each.id))];

    void askAct(ACT_KIND.TASKS_MEDIA_COMMENT_COUNTS, { ids }).then(
      (answer) => {
        for (const each of batch) {
          if ("failure" in answer) each.fail();
          else {
            const count = answer.counts[each.id];

            each.answer(
              count === undefined
                ? NO_COMMENTS
                : { open: count.open, unread: (count.unread ?? 0) > 0 },
            );
          }
        }
      },
      () => {
        for (const each of batch) each.fail();
      },
    );
  }
}

function commentCountOf(id: string): Promise<MediaCommentCount> {
  return new Promise((answer, fail) => {
    if (asked.length === 0) queueMicrotask(sendAsked);
    asked.push({ id, answer, fail: () => fail(COUNTS_UNANSWERED) });
  });
}

function mediaCommentCountQuery(id: string | undefined, on: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.MEDIA_COMMENT_COUNTS, id ?? ""],
    queryFn: id === undefined || id === "" || !on ? skipToken : () => commentCountOf(id),
    staleTime: COUNTS_FRESH_MS,
    retry: false,
  });
}

export function useMediaCommentCounts(
  ids: readonly (string | undefined)[],
): readonly MediaCommentCount[] {
  const on = useMediaCommentsContext() !== undefined;

  return useQueries({
    queries: ids.map((id) => mediaCommentCountQuery(id, on)),
    combine: (results) => results.map((result) => result.data ?? NO_COMMENTS),
  });
}

export function useRecountMediaComment(): (id: string) => void {
  const client = useQueryClient();

  return useCallback(
    (id) => {
      void client.invalidateQueries({ queryKey: [QUERY_ROOT.MEDIA_COMMENT_COUNTS, id] });
    },
    [client],
  );
}

export function useRecountMediaComments(): () => void {
  const client = useQueryClient();

  return useCallback(() => {
    void client.invalidateQueries({ queryKey: [QUERY_ROOT.MEDIA_COMMENT_COUNTS] });
  }, [client]);
}
