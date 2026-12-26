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

export interface PullRequestChanges {
  readonly files: readonly AgentChangedFile[] | undefined;
  readonly truncated: boolean;
  readonly url: string | undefined;
  readonly headSha: string | undefined;
  readonly failed: boolean;
  readonly refresh: () => Promise<void>;
}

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

export function usePullRequestChanges(key: PullRequestKey, reads = true): PullRequestChanges {
  const acts = useHostActs();
  const follow = useHostFollow();
  const { workspaceId, repository, number } = key;
  const part = PULL_REQUEST_PART.CHANGES;
  useFocusEffect(
    useCallback(
      () =>
        reads
          ? follow(
              () =>
                acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({ part, workspaceId, repository, number }),
              () => undefined,
            )
          : undefined,
      [acts, follow, part, workspaceId, repository, number, reads],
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

export interface PullRequestChangesHeld {
  readonly files: readonly AgentChangedFile[];
  readonly truncated: boolean;
  readonly headSha: string | undefined;
}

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
