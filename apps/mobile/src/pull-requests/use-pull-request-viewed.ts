import { LIVE_READ } from "@repo/features/live-wire";
import { pullRequestWriteWords } from "@repo/features/pull-request-model";
import { FILE_VIEWED_STATE, PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import {
  liveReadQuery,
  pullRequestViewedQuery,
  useFollowHold,
  useHostActs,
  useRead,
  useTransportLiveRead,
} from "@repo/host/react";
import { useCallback, useMemo } from "react";
import { useStandingEffect } from "../standing-effect.js";
import { useWrite } from "../use-write.js";
import type { PullRequestKey } from "./use-pull-request.js";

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
}

export function usePullRequestViewedRefresh(key: PullRequestKey): () => Promise<void> {
  return useTransportLiveRead(pullRequestViewedQuery(key, { rests: true })).retry;
}

function useMarks(key: PullRequestKey): Marks {
  const hold = useFollowHold();
  const reread = usePullRequestViewedRefresh(key);
  const { workspaceId, repository, number } = key;

  useStandingEffect(
    useCallback(
      () => hold(pullRequestViewedQuery({ workspaceId, repository, number })),
      [hold, workspaceId, repository, number],
    ),
  );

  const liveOnly = liveReadQuery(LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED, {
    ids: [workspaceId, repository, String(number)],
  });

  const rows = heldValue(useRead(liveOnly));

  const files =
    rows !== undefined && !("failure" in rows) && "files" in rows ? rows.files : undefined;

  const viewedPaths = useMemo(
    () =>
      new Set(
        files?.flatMap(({ path, state }) => (state === FILE_VIEWED_STATE.VIEWED ? [path] : [])),
      ),
    [files],
  );

  return {
    viewed: (path) => viewedPaths.has(path),
    note:
      rows !== undefined && files === undefined ? pullRequestWriteWords(rows)?.words : undefined,
    refresh: () => void reread(),
    readable: files !== undefined,
  };
}

export function usePullRequestViewed(key: PullRequestKey): PullRequestViewed {
  const { viewed, note, refresh } = useMarks(key);

  return { viewed, note, refresh };
}

export function useFileViewed(key: PullRequestKey, path: string): FileViewed {
  const acts = useHostActs();
  const write = useWrite();
  const marks = useMarks(key);
  const { workspaceId, repository, number } = key;
  const viewed = marks.viewed(path);

  const toggle = () =>
    void write(
      () =>
        acts[ACT_KIND.PULL_REQUESTS_ACTION]({
          workspaceId,
          repository,
          number,
          request: {
            action: viewed
              ? PULL_REQUEST_ACTION.UNMARK_FILE_VIEWED
              : PULL_REQUEST_ACTION.MARK_FILE_VIEWED,
            path,
          },
        }),
      { refused: (answer) => pullRequestWriteWords(answer)?.words },
    );

  return { viewed, toggle: marks.readable ? toggle : undefined };
}
