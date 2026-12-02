/**
 * use-feed-threads.ts -- the Manager chat threads the Inbox feed lists, kept to one workspace: what the feed draws its Manager threads' cards from and the sidebar's Inbox count counts them from, so the two read the same threads.
 */

import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { managerThreadsQuery } from "../live-reads.js";
import { useManagerWorkspaces } from "../task-list-collections.js";

/** No Manager thread, before the threads read lands. */
const NO_THREADS: readonly ManagerThreadView[] = [];

/** The feed's Manager threads, and whether their read is still to land. */
export interface FeedThreads {
  readonly threads: readonly ManagerThreadView[];
  readonly pending: boolean;
}

/**
 * The Manager chat threads the reader is in, of the Managers of
 * `workspaceId`, every workspace's where it names none. Note that the read
 * is the account's, every workspace's, so it is kept to the one the Inbox
 * lists, as its items are.
 */
export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
): FeedThreads {
  const read = useQuery(managerThreadsQuery(readerId));
  const managerWorkspaces = useManagerWorkspaces();
  const every = read.data?.threads ?? NO_THREADS;

  const threads = useMemo(
    () =>
      workspaceId === undefined
        ? every
        : every.filter((thread) => managerWorkspaces.get(thread.agentId) === workspaceId),
    [every, managerWorkspaces, workspaceId],
  );

  return { threads, pending: read.isPending };
}
