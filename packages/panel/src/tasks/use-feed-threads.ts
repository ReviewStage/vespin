import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { useAgentsPending, useManagerWorkspaces } from "../task-list-collections.js";

const NO_THREADS: readonly ManagerThreadView[] = [];

const NO_AGENT_IDS: readonly string[] = [];

export interface FeedThreads {
  readonly threads: readonly ManagerThreadView[];
  readonly pending: boolean;
  readonly older: (() => void) | undefined;
  readonly olderFailed: boolean;
}

export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
): FeedThreads {
  const held = useHeld(managerThreadsQuery(readerId));
  const managerWorkspaces = useManagerWorkspaces();
  const page = heldValue(held);
  const before = page?.before;
  const every = page?.threads ?? NO_THREADS;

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
  const pending = held.standing === HELD_STANDING.NEVER || placing;

  const asked = useRef<number | undefined>(undefined);
  const latest = useRef<number | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<number | undefined>(undefined);

  const { mutate: readOlder } = useMutation({
    ...actMutation(ACT_KIND.AGENTS_MANAGER_THREADS_OLDER),
    onSettled: (answer, _error, variables) => {
      if (variables.before !== latest.current) return;
      const failed = answer === undefined || "failure" in answer;

      if (failed) asked.current = undefined;
      setFailedAt(failed ? variables.before : undefined);
    },
  });

  const readBefore = useCallback(() => {
    if (before === undefined || asked.current === before) return;
    asked.current = before;
    latest.current = before;
    readOlder({ before });
  }, [before, readOlder]);

  const threads = useMemo(
    () =>
      workspaceId === undefined
        ? every
        : every.filter((thread) => managerWorkspaces.get(thread.agentId) === workspaceId),
    [every, managerWorkspaces, workspaceId],
  );

  return {
    threads,
    pending,
    older: before === undefined ? undefined : readBefore,
    olderFailed: before !== undefined && failedAt === before,
  };
}
