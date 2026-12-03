/**
 * use-feed-threads.ts -- the Manager chat threads the Inbox feed lists, kept to one workspace: what the feed draws its Manager threads' cards from and the sidebar's Inbox count counts them from, so the two read the same threads.
 */

import { MANAGER_THREADS_PAGE, type ManagerThreadView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectExperimentInAnyWorkspace,
  workspaceExperimentOnIn,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { actMutation } from "../act-mutations.js";
import { managerThreadsQuery, useHeld } from "../live-reads.js";
import { useManagerWorkspaces } from "../task-list-collections.js";
import { appStateQuery } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

/** Whether Instant surfaces is on in any workspace the account is in, for a feed that lists every workspace's. */
const INSTANT_ANYWHERE = selectExperimentInAnyWorkspace(EXPERIMENT.INSTANT_SURFACES);

/** The workspaces Instant surfaces is on in, which a Manager's thread marks are drawn at once in. */
function selectInstantWorkspaces(state: AppStateSnapshot): readonly string[] {
  return state.tasks.workspaces
    .filter((workspace) =>
      workspaceExperimentOnIn(state, workspace.id, EXPERIMENT.INSTANT_SURFACES),
    )
    .map((workspace) => workspace.id);
}

/** No Manager thread, before the threads read lands. */
const NO_THREADS: readonly ManagerThreadView[] = [];

/** The feed's Manager threads, whether their read is still to land, and the read of the page older than them where one stands and is drawn. */
export interface FeedThreads {
  readonly threads: readonly ManagerThreadView[];
  readonly pending: boolean;
  /** Whether the host draws a mark and a reminder on a thread of the Manager `agentId` at once as writes over the threads, which a refusal takes back: where Instant surfaces is on in that Manager's workspace, as the host asks. */
  readonly marksDrawn: (agentId: string) => boolean;
  /** Whether Instant surfaces is on where the feed is about (`workspaceId`, a Manager feed's own workspace, or any workspace for the feed of every workspace's). */
  readonly instant: boolean;
  readonly older: (() => void) | undefined;
  /** Whether the last read of the page older than the threads failed, which `older` asks again. */
  readonly olderFailed: boolean;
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
  const instantWorkspaces = useQuery({ ...appStateQuery, select: selectInstantWorkspaces }).data;

  const marksDrawn = useCallback(
    (agentId: string) => {
      const managerWorkspace = managerWorkspaces.get(agentId);

      return (
        managerWorkspace !== undefined && instantWorkspaces?.includes(managerWorkspace) === true
      );
    },
    [managerWorkspaces, instantWorkspaces],
  );

  const page = instant ? heldValue(held) : read.data;
  const pending = instant ? held.standing === HELD_STANDING.NEVER : read.isPending;
  const before = instant ? page?.before : undefined;

  // Note that the host holds the account's threads, every workspace's, and lays the older pages read in one feed under its newest page, so a feed Instant surfaces is off for draws the newest page alone, as it did before.
  const every = useMemo(() => {
    const held = page?.threads ?? NO_THREADS;

    return instant ? held : held.slice(0, MANAGER_THREADS_PAGE);
  }, [page, instant]);

  // Note that each cursor is asked once, whatever its answer, so a page that failed is asked again only once the reader scrolls to it anew, and a callback that is the same until the cursor moves never asks it again as the read settles.
  const asked = useRef<number | undefined>(undefined);
  /** The cursor last asked, whose answer alone settles whether the older page failed. */
  const latest = useRef<number | undefined>(undefined);
  // Note that a failure is held by the cursor it failed at, so it stands only while that cursor is the one the threads end at.
  const [failedAt, setFailedAt] = useState<number | undefined>(undefined);

  const { mutate: readOlder } = useMutation({
    ...actMutation(ACT_KIND.AGENTS_MANAGER_THREADS_OLDER),
    // Note that only the latest ask settles the failure, so one a moved cursor superseded never takes the current page's Try again away.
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
    marksDrawn,
    instant,
    older: before === undefined ? undefined : readBefore,
    olderFailed: before !== undefined && failedAt === before,
  };
}
