/**
 * use-pull-request-changes.ts -- a pull request's changed files as its Files screen lists them, read by its workspace, its repository, and its number, as the panel's Files changed reads them.
 *
 * The files are the host's held part of the pull request
 * (`PULL_REQUEST_PART.CHANGES`), followed while the Files screen is in
 * focus: every file GitHub lists, up to the read's bound, with its patch or
 * why it has none. What the phone kept from an earlier launch is drawn at
 * once, read again as the pull request's head moves, and a pull asks it
 * again; a read that failed stands beside the files read before it, which
 * stay drawn.
 */

import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { AgentChangedFile } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryChangesAnswerView } from "@repo/features/pull-request-view";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldAnswer, heldValue } from "@repo/host/held-read";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo } from "react";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";
import { type PullRequestKey, partIn } from "./use-pull-request.js";

/** A pull request's changed files as the Files screen draws them. */
export interface PullRequestChanges {
  /** The files GitHub lists, in its order; none until a read answered with them. */
  readonly files: readonly AgentChangedFile[] | undefined;
  /** Whether GitHub listed more files than the read carries. */
  readonly truncated: boolean;
  /** The pull request's address on GitHub, where a read gave it. */
  readonly url: string | undefined;
  /** The head commit the files' patches were read at, which a comment on one of their lines names; none where the read gave none. */
  readonly headSha: string | undefined;
  /** Whether the last read did not answer with the files. */
  readonly failed: boolean;
  /** Reads the files again. */
  readonly refresh: () => Promise<void>;
}

/** What an answer that carries the files says of them. Note that a pull request GitHub no longer answers for reads as changing nothing. */
function landedOf(answer: Exclude<RepositoryChangesAnswerView, { readonly failure: unknown }>) {
  const { pullRequest } = answer;

  return pullRequest === null
    ? { files: [], truncated: false, url: undefined, headSha: undefined }
    : {
        files: pullRequest.files,
        truncated: pullRequest.truncated,
        url: pullRequest.url,
        headSha: pullRequest.headSha,
      };
}

/** The changed files of the pull request `key` names as the host holds them, followed while the screen is in focus. */
export function usePullRequestChanges(key: PullRequestKey): PullRequestChanges {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  const part = PULL_REQUEST_PART.CHANGES;
  useFocusEffect(
    useCallback(
      () =>
        follow(
          () => acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, workspaceId, repository, number }),
          () => undefined,
        ),
      [acts, follow, part, workspaceId, repository, number],
    ),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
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
      headSha: landed?.headSha,
      failed: read.standing === HELD_STANDING.NEVER_FAILED,
      refresh: () =>
        acts[ACT_KIND.PULL_REQUESTS_PART_RETRY]({ part, workspaceId, repository, number }).catch(
          (error) => console.error("The pull request's changed files read did not land.", error),
        ),
    };
  }, [held, acts, part, workspaceId, repository, number]);
}

/** A pull request's changed files as an earlier read holds them, which the page's rows count. */
export interface PullRequestChangesHeld {
  /** The files GitHub lists, in its order, as the Files screen last read them. */
  readonly files: readonly AgentChangedFile[];
  /** Whether GitHub listed more files than the read carries. */
  readonly truncated: boolean;
  /** The head commit the files were read at; none where the read gave none. */
  readonly headSha: string | undefined;
}

/**
 * The changed files of the pull request `key` names as the Files screen's
 * read holds them, as the panel's tabs count the files only once Files
 * changed has read them: none until that screen read them, and from then on
 * the host's held part the Files screen follows, which this follows too
 * while the calling screen is in focus once the host holds it, so the host
 * reads it again as the head moves. It starts no read of its own as the
 * page opens.
 */
export function usePullRequestChangesHeld(key: PullRequestKey): PullRequestChangesHeld | undefined {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;

  const part = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
  );

  const partAnswer = heldValue(heldAnswer(part));
  const partHeld = partAnswer !== undefined;

  // Note that once the host holds the files the page follows them while in focus, so a push that moves the head reads them again here too, and holds none before, so its first open reads no files.
  useFocusEffect(
    useCallback(() => {
      if (!partHeld) return undefined;

      return follow(
        () =>
          acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({
            part: PULL_REQUEST_PART.CHANGES,
            workspaceId,
            repository,
            number,
          }),
        () => undefined,
      );
    }, [partHeld, acts, follow, workspaceId, repository, number]),
  );

  return partAnswer === undefined ? undefined : landedOf(partAnswer);
}
