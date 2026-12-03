/**
 * use-feed-threads.ts -- the Manager chat threads the Inbox feed lists, kept to one workspace: what the feed draws its Manager threads' cards from and the sidebar's Inbox count counts them from, so the two read the same threads.
 */

import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import { selectExperimentInAnyWorkspace } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { actMutation } from "../act-mutations.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { useManagerWorkspaces } from "../task-list-collections.js";
import { appStateQuery } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

/** Whether Instant surfaces is on in any workspace the account is in, for a feed that lists every workspace's. */
const INSTANT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.INSTANT_SURFACES);

/** No Manager thread, before the threads read lands. */
const NO_THREADS: readonly ManagerThreadView[] = [];

/** The feed's Manager threads, whether their read is still to land, and the read of the page older than them where one stands and is drawn. */
export interface FeedThreads {
  readonly threads: readonly ManagerThreadView[];
  readonly pending: boolean;
  /** Whether the host draws a thread's mark and reminder at once as writes over the threads, which a refusal takes back: where Instant surfaces is on in any workspace, as the host holds the account's threads, every workspace's. */
  readonly marksDrawn: boolean;
  readonly older: (() => void) | undefined;
}

/**
 * The Manager chat threads the reader is in, of the Managers of
 * `workspaceId`, every workspace's where it names none. Note that the read
 * is the account's, every workspace's, so it is kept to the one the Inbox
 * lists, as its items are. Where Instant surfaces is on in the workspace
 * the feed is about, `workspaceId` or else a Manager feed's own
 * `managerWorkspaceId`, or in any workspace for the feed of every
 * workspace's, which names neither, the threads draw from what the host
 * holds (`useHeld`), kept from a launch before included, so they stand in
 * the feed's first frame and the feed's order never waits on the service;
 * otherwise from the query's own answer, as before. There, too, the page
 * older than the threads held is read as the reader scrolls past them
 * (`older`), once at a time, and laid below them by the host.
 */
export function useFeedThreads(
  readerId: string | undefined,
  workspaceId: string | undefined,
  managerWorkspaceId?: string | undefined,
): FeedThreads {
  const query = managerThreadsQuery(readerId);
  const read = useQuery(query);
  const held = useHeld(query);
  const managerWorkspaces = useManagerWorkspaces();

  // Note that a Manager's own feed is about the Manager's workspace, so it is gated there rather than anywhere.
  const gatedIn = workspaceId ?? managerWorkspaceId;

  const instantHere = useWorkspaceExperiment(gatedIn, EXPERIMENT.INSTANT_SURFACES);
  const instantAnywhere = useQuery({ ...appStateQuery, select: INSTANT_ANYWHERE }).data === true;

  const instant = gatedIn === undefined ? instantAnywhere : instantHere;

  const page = instant ? heldValue(held) : read.data;
  const every = page?.threads ?? NO_THREADS;
  const pending = instant ? held.standing === HELD_STANDING.NEVER : read.isPending;
  const before = instant ? page?.before : undefined;

  const { mutate: readOlder, isPending: olderReading } = useMutation(
    actMutation(ACT_KIND.AGENTS_MANAGER_THREADS_OLDER),
  );

  const readBefore = useCallback(() => {
    if (before !== undefined && !olderReading) readOlder({ before });
  }, [before, olderReading, readOlder]);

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
    marksDrawn: instantAnywhere,
    older: before === undefined ? undefined : readBefore,
  };
}
