import {
  PULL_REQUEST_CHAPTERS_CALL_FAILURE,
  type PullRequestChaptersAnswerView,
} from "@repo/features/pull-request-chapters-view";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import {
  repositoryPullRequestChaptersQuery,
  repositoryPullRequestChaptersRetryMutation,
  useHeld,
} from "../live-reads.js";
import type { PullRequestSource } from "./pull-request-source.js";

const UNANSWERED: PullRequestChaptersAnswerView = {
  failure: PULL_REQUEST_CHAPTERS_CALL_FAILURE.UNANSWERED,
};

export interface ChaptersHeld {
  readonly number: number;
  readonly head: string | undefined;
}

export interface ChaptersRead {
  readonly answer: PullRequestChaptersAnswerView | undefined;
  readonly head: string | undefined;
  readonly retry: () => void;
  readonly generate: () => void;
  readonly generating: number | undefined;
}

export function useChaptersRead(
  source: PullRequestSource,
  shown: boolean,
  held: ChaptersHeld | undefined,
  refresh: () => void,
): ChaptersRead {
  const asked = shown && held !== undefined ? source.pullRequest : undefined;
  const read = useHeld(repositoryPullRequestChaptersQuery(asked));
  const { mutate: retryChapters } = useMutation(repositoryPullRequestChaptersRetryMutation());

  const retry = useCallback(() => {
    if (asked !== undefined) retryChapters(asked);
  }, [retryChapters, asked]);

  const readAnswer: PullRequestChaptersAnswerView | undefined =
    heldValue(read) ?? (read.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : undefined);

  const [generated, setGenerated] = useState<
    { readonly of: unknown; readonly answer: PullRequestChaptersAnswerView } | undefined
  >(undefined);

  const [generating, setGenerating] = useState<number | undefined>(undefined);
  const latest = useRef({ source, readAnswer, refresh });
  latest.current = { source, readAnswer, refresh };
  const out = useRef(false);

  const generate = useCallback(() => {
    if (out.current) return;
    out.current = true;
    setGenerating(Date.now());
    latest.current.source.generateChapters().then((answer) => {
      out.current = false;
      setGenerating(undefined);
      setGenerated({ of: latest.current.readAnswer, answer });
      latest.current.refresh();
    });
  }, []);

  const answer =
    generated !== undefined && generated.of === readAnswer ? generated.answer : readAnswer;

  return { answer, head: held?.head, retry, generate, generating };
}
