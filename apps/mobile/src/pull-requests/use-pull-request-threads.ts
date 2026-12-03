import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { ReviewThread } from "@repo/features/agent-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMemo } from "react";
import { type PullRequestKey, usePullRequestParts } from "./use-pull-request.js";

const THREAD_PARTS = [PULL_REQUEST_PART.PULL_REQUEST, PULL_REQUEST_PART.CONVERSATION] as const;

const NO_THREADS: readonly ReviewThread[] = [];

export interface PullRequestThreads {
  readonly threads: readonly ReviewThread[];
  readonly headSha: string | undefined;
  readonly answered: boolean;
}

export function usePullRequestThreads(key: PullRequestKey): PullRequestThreads {
  const parts = usePullRequestParts(key, THREAD_PARTS);
  const conversation = heldValue(parts.conversation)?.pullRequest;
  const headSha = heldValue(parts.pullRequest)?.pullRequest?.merging?.headSha;

  const threads = useMemo(
    () => conversation?.conversation.flatMap((entry) => entry.threads ?? []) ?? NO_THREADS,
    [conversation],
  );

  const answered =
    parts.conversation.standing === HELD_STANDING.LIVE &&
    parts.pullRequest.standing === HELD_STANDING.LIVE;

  return { threads, headSha, answered };
}
