/**
 * use-pull-request-threads.ts -- a pull request's review threads, as a file's diff stands them under their lines, read from the pull request's conversation as the panel's Files changed reads them.
 *
 * The threads ride the conversation (`PULL_REQUEST_PART.CONVERSATION`), each
 * under the review it was opened in, held by the host while a screen showing
 * them is in focus (`usePullRequestParts`), as the pull request's page and a
 * thread's own screen hold it, so they share the one read. The pull request's
 * own part rides beside it for its head commit, which a thread's line is
 * counted at, so a diff read at an older head can tell its lines no longer
 * match.
 */

import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { ReviewThread } from "@repo/features/agent-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMemo } from "react";
import { type PullRequestKey, usePullRequestParts } from "./use-pull-request.js";

/** The parts the threads and the head they stand at are read from. */
const THREAD_PARTS = [PULL_REQUEST_PART.PULL_REQUEST, PULL_REQUEST_PART.CONVERSATION] as const;

/** No threads, the same array every draw, so a diff is not read again for want of them. */
const NO_THREADS: readonly ReviewThread[] = [];

/** A pull request's review threads, and the head commit their lines are counted at. */
export interface PullRequestThreads {
  /** The threads, in the conversation's order; none until the conversation is read, or where its read failed. */
  readonly threads: readonly ReviewThread[];
  /** The pull request's head commit, where its part was read and it is still open. */
  readonly headSha: string | undefined;
  /** Whether this session read both the threads and the head, so their lines are counted at the head named; a kept read may predate a push. */
  readonly answered: boolean;
}

/** The review threads of the pull request `key` names, and the head they stand at. */
export function usePullRequestThreads(key: PullRequestKey): PullRequestThreads {
  const parts = usePullRequestParts(key, THREAD_PARTS);
  const conversation = heldValue(parts.conversation)?.pullRequest;
  const headSha = heldValue(parts.pullRequest)?.pullRequest?.merging?.headSha;

  const threads = useMemo(
    () => conversation?.conversation.flatMap((entry) => entry.threads ?? []) ?? NO_THREADS,
    [conversation],
  );

  // Note that a kept conversation may be from before a push the kept or live head is after, so only two live reads say where its lines are.
  const answered =
    parts.conversation.standing === HELD_STANDING.LIVE &&
    parts.pullRequest.standing === HELD_STANDING.LIVE;

  return { threads, headSha, answered };
}
