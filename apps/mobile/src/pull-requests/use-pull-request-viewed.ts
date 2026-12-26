import { signedInAccountId } from "@repo/credentials/snapshot";
import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { pullRequestWriteWords } from "@repo/features/pull-request-model";
import type { RepositoryPullRequestWriteAnswerView } from "@repo/features/pull-request-view";
import {
  FILE_VIEWED_STATE,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
} from "@repo/features/pull-request-write-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  hashKey,
  type Mutation,
  type MutationState,
  useMutation,
  useMutationState,
  useQuery,
} from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { type PullRequestKey, partIn } from "./use-pull-request.js";

const MUTATION_ROOT = "pull-request-viewed";

interface Press {
  readonly path: string;
  readonly viewed: boolean;
}

class MarkRefused extends Error {
  readonly words: string | undefined;
  readonly at = Date.now();

  constructor(answer: RepositoryPullRequestWriteAnswerView) {
    const words = pullRequestWriteWords(answer)?.words;
    super(words);
    this.words = words;
  }
}

function settledAt(state: MutationState): number {
  if (state.error instanceof MarkRefused) return state.error.at;

  // SAFETY: every mutation under the marks' key is built by `useFileViewed`, whose answer is the time its read landed.
  const data = state.data as { readonly at: number } | undefined;

  return data?.at ?? 0;
}

function standing(state: MutationState, readAt: number): boolean {
  return state.status === "pending" || settledAt(state) > readAt;
}

export interface PullRequestViewed {
  readonly viewed: (path: string) => boolean;
  readonly note: string | undefined;
  readonly refresh: () => void;
}

export interface FileViewed {
  readonly viewed: boolean;
  readonly toggle: (() => void) | undefined;
}

interface Marks extends PullRequestViewed {
  readonly readable: boolean;
  readonly mutationKey: readonly unknown[];
}

export function usePullRequestViewedRefresh(key: PullRequestKey): () => Promise<void> {
  const acts = useHostActs();
  const { workspaceId, repository, number } = key;

  return useCallback(
    () =>
      acts[ACT_KIND.PULL_REQUESTS_PART_RETRY]({
        part: PULL_REQUEST_PART.VIEWED,
        workspaceId,
        repository,
        number,
      }).then(
        () => undefined,
        (cause: unknown) => console.error("The viewed marks' read did not land.", cause),
      ),
    [acts, workspaceId, repository, number],
  );
}

function useMarks(key: PullRequestKey, reads = true): Marks {
  const acts = useHostActs();
  const follow = useHostFollow();
  const reread = usePullRequestViewedRefresh(key);
  const { workspaceId, repository, number } = key;

  useFocusEffect(
    useCallback(
      () =>
        reads
          ? follow(
              () =>
                acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({
                  part: PULL_REQUEST_PART.VIEWED,
                  workspaceId,
                  repository,
                  number,
                }),
              () => undefined,
            )
          : undefined,
      [acts, follow, workspaceId, repository, number, reads],
    ),
  );

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const read = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
  }).data;

  const rows = read?.rows;

  const files =
    rows !== undefined && !("failure" in rows) && "files" in rows ? rows.files : undefined;

  const [readAt, setReadAt] = useState(0);
  useEffect(() => {
    if (files !== undefined) setReadAt(Date.now());
  }, [files]);

  const mutationKey = [MUTATION_ROOT, accountId, repository.toLowerCase(), number];

  const presses = useMutationState({
    filters: {
      mutationKey,
      predicate: (each: Mutation) => standing(each.state, readAt),
    },
    select: (each) => ({
      // SAFETY: every mutation under this key is `useFileViewed`'s, whose variables are a press.
      press: each.state.variables as Press,
      refused: each.state.error instanceof MarkRefused ? each.state.error : undefined,
    }),
  });

  const viewed = (path: string): boolean => {
    const newest = presses.findLast(
      (each) => each.press.path === path && each.refused === undefined,
    );

    if (newest !== undefined) return newest.press.viewed;

    return (
      files?.some((file) => file.path === path && file.state === FILE_VIEWED_STATE.VIEWED) ?? false
    );
  };

  const refusal = presses.findLast((each) => each.refused !== undefined)?.refused;

  return {
    viewed,
    note:
      refusal?.words ??
      (rows !== undefined && files === undefined ? pullRequestWriteWords(rows)?.words : undefined),
    refresh: () => void reread(),
    readable: files !== undefined,
    mutationKey,
  };
}

export function usePullRequestViewed(key: PullRequestKey, reads = true): PullRequestViewed {
  const { viewed, note, refresh } = useMarks(key, reads);

  return { viewed, note, refresh };
}

export function useFileViewed(key: PullRequestKey, path: string): FileViewed {
  const acts = useHostActs();
  const marks = useMarks(key);
  const { workspaceId, repository, number } = key;

  const fileKey = [...marks.mutationKey, path];

  const mark = useMutation({
    mutationKey: fileKey,
    scope: { id: hashKey(fileKey) },
    mutationFn: async (press: Press) => {
      const answer = await acts[ACT_KIND.PULL_REQUESTS_ACTION]({
        workspaceId,
        repository,
        number,
        request: {
          action: press.viewed
            ? PULL_REQUEST_ACTION.MARK_FILE_VIEWED
            : PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED,
          path: press.path,
        },
      });

      if ("failure" in answer || answer.outcome !== PULL_REQUEST_WRITE_OUTCOME.DONE) {
        throw new MarkRefused(answer);
      }

      return { at: Date.now() };
    },
    retry: false,
  });

  const viewed = marks.viewed(path);

  return {
    viewed,
    toggle: marks.readable ? () => mark.mutate({ path, viewed: !viewed }) : undefined,
  };
}
