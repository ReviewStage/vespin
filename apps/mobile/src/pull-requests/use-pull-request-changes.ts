/**
 * use-pull-request-changes.ts -- a pull request's changed files as its Files screen lists them, read by its workspace, its repository, and its number, as the panel's Files changed reads them.
 *
 * The files are the panel's one read of them (`ACT_KIND.PULL_REQUESTS_CHANGES`,
 * `@repo/panel`'s `pullRequestChangesQueryOptions`): every file GitHub
 * lists, up to the read's bound, with its patch or why it has none. They
 * are read as the Files screen first shows and on a pull to refresh, never
 * as the pull request's page opens, and a file's screen draws from that
 * same read, so the page costs no more than it did; a read
 * that failed stands beside the files read before it, which stay drawn.
 * The reads are kept under the account signed in and the repository, whatever
 * the case it is spelled in, and the number, since a pull request's files
 * are the same whichever workspace reads them.
 *
 * Under Instant surfaces the files are the host's held part of the pull
 * request instead (`PULL_REQUEST_PART.CHANGES`), followed while the screen
 * is in focus: what the phone kept from an earlier launch drawn at once,
 * read again as the pull request's head moves, and a pull asking it again.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { AgentChangedFile } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryChangesAnswerView } from "@repo/features/pull-request-view";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaceExperiment } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldAnswer, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { type PullRequestKey, partIn } from "./use-pull-request.js";

/** Where the reads this hook makes are kept among the app's queries. */
const QUERY_ROOT = "pull-request-changes";

/** A pull request's changed files as the Files screen draws them. */
export interface PullRequestChanges {
  /** The files GitHub lists, in its order; none until a read answered with them. */
  readonly files: readonly AgentChangedFile[] | undefined;
  /** Whether GitHub listed more files than the read carries. */
  readonly truncated: boolean;
  /** The pull request's address on GitHub, where a read gave it. */
  readonly url: string | undefined;
  /** Whether the last read did not answer with the files. */
  readonly failed: boolean;
  /** Reads the files again. */
  readonly refresh: () => Promise<void>;
}

/** A read the service answered without the files, which stands as the query's error so the files read before it stay drawn beside it, as the panel's Files changed keeps them. */
class ChangesUnread extends Error {}

/** What an answer that carries the files says of them, or a refusal thrown where it says why it carries none. Note that a pull request GitHub no longer answers for reads as changing nothing. */
function landedOf(answer: RepositoryChangesAnswerView) {
  if ("failure" in answer) throw new ChangesUnread();

  const { pullRequest } = answer;

  return pullRequest === null
    ? { files: [], truncated: false, url: undefined }
    : { files: pullRequest.files, truncated: pullRequest.truncated, url: pullRequest.url };
}

/** The changed files of the pull request `key` names as the host holds them, followed while the screen is in focus where `on`. */
function useHeldChanges(key: PullRequestKey, on: boolean): PullRequestChanges {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  const part = PULL_REQUEST_PART.CHANGES;
  useFocusEffect(
    useCallback(() => {
      if (!on) return undefined;

      return follow(
        () => acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, workspaceId, repository, number }),
        () => undefined,
      );
    }, [on, acts, follow, part, workspaceId, repository, number]),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        on
          ? partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES], {
              workspaceId,
              repository,
              number,
            })
          : undefined,
      [on, workspaceId, repository, number],
    ),
  );

  return useMemo(() => {
    const read = heldAnswer(held);
    const answer = heldValue(read);
    const landed = answer === undefined ? undefined : landedOf(answer);

    return {
      files: landed?.files,
      truncated: landed?.truncated ?? false,
      url: landed?.url,
      failed: read.standing === HELD_STANDING.NEVER_FAILED,
      refresh: () =>
        acts[ACT_KIND.PULL_REQUESTS_PART_RETRY]({ part, workspaceId, repository, number }).catch(
          (error) => console.error("The pull request's changed files read did not land.", error),
        ),
    };
  }, [held, acts, part, workspaceId, repository, number]);
}

/** The changed files of the pull request `key` names, read as the screen first shows. */
export function usePullRequestChanges(key: PullRequestKey): PullRequestChanges {
  const acts = useHostActs();

  // Note that the reads are kept under the account signed in, so another account's never draws from them.
  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const experimentSelect = useMemo(
    () => selectWorkspaceExperiment(key.workspaceId, EXPERIMENT.INSTANT_SURFACES),
    [key.workspaceId],
  );

  const { data: instant = false } = useQuery({ ...appStateQuery, select: experimentSelect });
  const held = useHeldChanges(key, instant);

  const read = useQuery({
    queryKey: [QUERY_ROOT, accountId, key.repository.toLowerCase(), key.number],
    queryFn: () => acts[ACT_KIND.PULL_REQUESTS_CHANGES](key).then(landedOf),
    // Note that the files read are never read again as a screen shows or comes back into focus, so a file's screen draws from the list's read; a pull reads them again, and the cache lets them go once no screen has held them for its own few minutes.
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    enabled: !instant,
  });

  if (instant) return held;

  return {
    files: read.data?.files,
    truncated: read.data?.truncated ?? false,
    url: read.data?.url,
    failed: read.isError,
    refresh: async () => {
      await read.refetch();
    },
  };
}
