/**
 * use-feed-threads.ts -- the Manager chat threads the Inbox feed lists, kept to one workspace: what the feed draws its Manager threads' cards from and the sidebar's Inbox count counts them from, so the two read the same threads.
 */

import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { useManagerWorkspaces } from "../task-list-collections.js";
import { appStateQuery } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

/** Whether Instant surfaces is on in any workspace the account is in, for a feed that lists every workspace's. */
const INSTANT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.INSTANT_SURFACES);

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
 * lists, as its items are. Where Instant surfaces is on in the workspace
 * the feed is about, `workspaceId`'s or else the Manager's `managerId`
 * names, or in any workspace for the feed of every workspace's, which names
 * neither, the threads draw from what the host
 * holds (`useHeld`), kept from a launch before included, so they stand in
 * the feed's first frame and the feed's order never waits on the service;
 * otherwise from the query's own answer, as before.
 */
export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
  managerId?: string | undefined,
): FeedThreads {
  const query = managerThreadsQuery(readerId);
  const read = useQuery(query);
  const held = useHeld(query);
  const managerWorkspaces = useManagerWorkspaces();

  // Note that a Manager's own feed is about the Manager's workspace, so it is gated there rather than anywhere.
  const gatedIn =
    workspaceId ?? (managerId === undefined ? undefined : managerWorkspaces.get(managerId));

  const instantHere = useWorkspaceExperiment(gatedIn, EXPERIMENT.INSTANT_SURFACES);
  const instantAnywhere = useQuery({ ...appStateQuery, select: INSTANT_ANYWHERE }).data === true;

  const instant =
    workspaceId === undefined && managerId === undefined ? instantAnywhere : instantHere;

  const every = (instant ? heldValue(held) : read.data)?.threads ?? NO_THREADS;
  const pending = instant ? held.standing === HELD_STANDING.NEVER : read.isPending;

  const threads = useMemo(
    () =>
      workspaceId === undefined
        ? every
        : every.filter((thread) => managerWorkspaces.get(thread.agentId) === workspaceId),
    [every, managerWorkspaces, workspaceId],
  );

  return { threads, pending };
}
