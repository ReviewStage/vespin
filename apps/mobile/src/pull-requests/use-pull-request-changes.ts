import type { AgentChangedFile } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { RepositoryChangesAnswerView } from "@repo/features/pull-request-view";
import { HELD_STANDING, heldAnswer, heldValue } from "@repo/host/held-read";
import {
  liveReadQuery,
  pullRequestChangesQuery,
  useFollowHold,
  useRead,
  useTransportLiveRead,
} from "@repo/host/react";
import { useCallback, useMemo } from "react";
import { useStandingEffect } from "../standing-effect.js";
import type { PullRequestKey } from "./use-pull-request.js";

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

function useChangesFollowed(
  { workspaceId, repository, number }: PullRequestKey,
  followed: boolean,
) {
  const hold = useFollowHold();
  useStandingEffect(
    useCallback(
      () =>
        followed ? hold(pullRequestChangesQuery({ workspaceId, repository, number })) : undefined,
      [followed, hold, workspaceId, repository, number],
    ),
  );
}

export function usePullRequestChanges(key: PullRequestKey): PullRequestChanges {
  useChangesFollowed(key, true);
  const { held, retry } = useTransportLiveRead(pullRequestChangesQuery(key, { rests: true }));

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
      refresh: retry,
    };
  }, [held, retry]);
}

export interface PullRequestChangesHeld {
  readonly files: readonly AgentChangedFile[];
  readonly truncated: boolean;
  readonly headSha: string | undefined;
}

export function usePullRequestChangesHeld(key: PullRequestKey): PullRequestChangesHeld | undefined {
  const liveOnly = liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES, {
    ids: [key.workspaceId, key.repository, String(key.number)],
  });

  const answer = heldValue(heldAnswer(useRead(liveOnly)));
  useChangesFollowed(key, answer !== undefined);

  return answer === undefined ? undefined : landedOf(answer);
}
