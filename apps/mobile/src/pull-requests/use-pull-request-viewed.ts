import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { pullRequestWriteWords } from "@repo/features/pull-request-model";
import { FILE_VIEWED_STATE, PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useMemo } from "react";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { useWrite } from "../use-write.js";
import { type PullRequestKey, partIn } from "./use-pull-request.js";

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

function useMarks(key: PullRequestKey): Marks {
  const acts = useHostActs();
  const follow = useHostFollow();
  const reread = usePullRequestViewedRefresh(key);
  const { workspaceId, repository, number } = key;

  useFocusEffect(
    useCallback(
      () =>
        follow(
          () =>
            acts[ACT_KIND.PULL_REQUESTS_PART_FOLLOW]({
              part: PULL_REQUEST_PART.VIEWED,
              workspaceId,
              repository,
              number,
            }),
          () => undefined,
        ),
      [acts, follow, workspaceId, repository, number],
    ),
  );

  const read = useAppState(
    useCallback(
      (state: AppStateSnapshot) =>
        partIn(state[LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED], {
          workspaceId,
          repository,
          number,
        }),
      [workspaceId, repository, number],
    ),
  );

  const rows = read?.rows;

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
