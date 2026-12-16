import { DESCRIPTION_COMMENT_BOUNDS } from "@repo/features/description-comment-wire";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, skipToken, useQueries, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { askAct } from "../act.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useMediaCommentsContext } from "./media-comments-context.js";

const COUNTS_FRESH_MS = 30_000;

interface CountAsk {
  readonly id: string;
  readonly answer: (open: number) => void;
}

let asked: CountAsk[] = [];

function sendAsked(): void {
  const sent = asked;
  asked = [];

  for (let from = 0; from < sent.length; from += DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA) {
    const batch = sent.slice(from, from + DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA);
    const ids = [...new Set(batch.map((each) => each.id))];

    void askAct(ACT_KIND.TASKS_MEDIA_COMMENT_COUNTS, { ids })
      .then((answer) => ("failure" in answer ? {} : answer.counts))
      .catch(() => ({}))
      .then((counts: Readonly<Record<string, { readonly open: number }>>) => {
        for (const each of batch) each.answer(counts[each.id]?.open ?? 0);
      });
  }
}

function openCommentsOf(id: string): Promise<number> {
  return new Promise((answer) => {
    if (asked.length === 0) queueMicrotask(sendAsked);
    asked.push({ id, answer });
  });
}

function mediaCommentCountQuery(id: string | undefined, on: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.MEDIA_COMMENT_COUNTS, id ?? ""],
    queryFn: id === undefined || id === "" || !on ? skipToken : () => openCommentsOf(id),
    staleTime: COUNTS_FRESH_MS,
    retry: false,
  });
}

export function useOpenMediaComments(ids: readonly (string | undefined)[]): readonly number[] {
  const on = useMediaCommentsContext() !== undefined;

  return useQueries({
    queries: ids.map((id) => mediaCommentCountQuery(id, on)),
    combine: (results) => results.map((result) => result.data ?? 0),
  });
}

export function useRecountMediaComments(): () => void {
  const client = useQueryClient();

  return useCallback(() => {
    void client.invalidateQueries({ queryKey: [QUERY_ROOT.MEDIA_COMMENT_COUNTS] });
  }, [client]);
}
