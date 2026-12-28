import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { threadViewOf } from "@repo/host/thread-view";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { usePoolRows } from "../pool-rows.js";
import { useAgentsPending, useManagerWorkspaces } from "../task-list-collections.js";

type DrawnThread = PoolKindRows[typeof POOL_KIND.MANAGER_THREAD];

const NO_THREADS: readonly ManagerThreadView[] = [];

const NO_AGENT_IDS: readonly string[] = [];

interface ThreadsRead {
  readonly every: readonly ManagerThreadView[];
  readonly pending: boolean;
  readonly older: (() => void) | undefined;
  readonly olderFailed: boolean;
  readonly heldSome: boolean;
  readonly heldNewest: boolean;
}

export interface FeedThreads extends Omit<ThreadsRead, "every"> {
  readonly threads: readonly ManagerThreadView[];
}

function useDeviceThreads(readerId: string | undefined): ThreadsRead {
  const window = usePoolRows(POOL_KIND.MANAGER_THREAD, POOL_INDEX.WHOLE, readerId);
  const rows = window.status === WINDOW_READ.ROWS ? window.rows : undefined;
  const whole = window.status === WINDOW_READ.ROWS && window.settled;
  const every = useMemo(() => rows?.map((row) => threadViewOf(row)) ?? NO_THREADS, [rows]);
  const [endedAt, setEndedAt] = useState<readonly DrawnThread[] | undefined>(undefined);
  const asking = useRef(false);
  const { mutate: readEarlier, isError } = useMutation(actMutation(ACT_KIND.POOL_ROWS_OLDER));

  const older = useCallback(() => {
    if (readerId === undefined || asking.current) return;
    asking.current = true;
    readEarlier(
      { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: readerId },
      {
        onSuccess: (answer) => {
          if ("more" in answer && !answer.more) setEndedAt(rows);
        },
        onSettled: () => {
          asking.current = false;
        },
      },
    );
  }, [readEarlier, readerId, rows]);

  return {
    every,
    pending: window.status === WINDOW_READ.READING || (rows !== undefined && !whole),
    older: !whole || endedAt === rows ? undefined : older,
    olderFailed: isError,
    heldSome: rows !== undefined,
    heldNewest: rows !== undefined,
  };
}

export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
): FeedThreads {
  const { every, ...read } = useDeviceThreads(readerId);
  const managerWorkspaces = useManagerWorkspaces();

  const unplaced = useMemo(
    () =>
      workspaceId === undefined
        ? NO_AGENT_IDS
        : every.flatMap((thread) =>
            managerWorkspaces.has(thread.agentId) ? [] : [thread.agentId],
          ),
    [every, managerWorkspaces, workspaceId],
  );

  const placing = useAgentsPending(unplaced);

  const threads = useMemo(
    () =>
      workspaceId === undefined
        ? every
        : every.filter((thread) => managerWorkspaces.get(thread.agentId) === workspaceId),
    [every, managerWorkspaces, workspaceId],
  );

  return { ...read, threads, pending: read.pending || placing };
}
