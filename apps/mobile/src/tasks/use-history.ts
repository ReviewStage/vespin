/**
 * use-history.ts -- one task description's version history as the phone reads it: the revisions the host follows while the history stands, an older page read on a press, one version read whole, and its restore.
 *
 * The host follows the history's newest page while a screen holds it
 * (`TASKS_HISTORY_FOLLOW`), as the panel's version history holds it, and lays
 * each older page read (`TASKS_REVISIONS`) after it, so a save lands at the
 * head of the list as it lands. A version is read once by its number
 * (`TASKS_REVISION`), and a restore (`TASKS_RESTORE`) arrives in the document
 * as any other save does, at the head of the history. The history draws at
 * once from what the phone kept of it from an earlier launch, its newest
 * page, and the service's answer replaces it in place (`useHeld`).
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { DescriptionRevisionsAnswer } from "@repo/features/task-wire";
import type { TasksRevisionAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { selectTaskHistory } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

/** Where a read of an older page of the history stands. */
export const HISTORY_READ = {
  READING: "reading",
  READY: "ready",
  FAILED: "failed",
} as const;

type HistoryRead = (typeof HISTORY_READ)[keyof typeof HISTORY_READ];

/** One task's history as its list draws it. */
export interface TaskHistory {
  /** The revisions held, newest first, and where the next older page is read before: kept or read, or why there are none yet. */
  readonly read: HeldRead<DescriptionRevisionsAnswer>;
  /** Reads the history again after its read failed with none held. */
  readonly retry: () => void;
  /** Where the older page's read stands, none before one is asked. */
  readonly older: HistoryRead | undefined;
  /** Reads the page older than the oldest read. */
  readOlder: () => void;
  /** Who is reading, by whom a revision of their own is named You. */
  readonly readerId: string | undefined;
}

/** Says on the console a read asked again that did not go; the list still says the read failed. */
function retryLost(cause: unknown): void {
  console.error("Reading the version history again did not go.", cause);
}

/** The version that stands now, as the history the list follows holds it. */
export interface NewestVersion {
  /** Its number; none while the history is unread. */
  readonly seq: number | undefined;
  /** Whether that is only what the phone kept from an earlier launch, before the service answered. */
  readonly kept: boolean;
}

/** The version that stands now, as the history the list follows holds it (`NewestVersion`). */
export function useNewestVersion(taskId: string): NewestVersion {
  const read = useHeld(useMemo(() => selectTaskHistory(taskId), [taskId]));

  return { seq: heldValue(read)?.revisions[0]?.seq, kept: read.standing === HELD_STANDING.KEPT };
}

/** One task's version history, followed while the screen that calls it stands. */
export function useTaskHistory(taskId: string): TaskHistory {
  const acts = useHostActs();
  const [older, setOlder] = useState<HistoryRead | undefined>(undefined);
  useLiveFollow(taskId, (id) => acts[ACT_KIND.TASKS_HISTORY_FOLLOW]({ taskId: id }));

  const read = useHeld(useMemo(() => selectTaskHistory(taskId), [taskId]));

  const { data: readerId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const page = heldValue(read);

  // Note that the page lands in the history the host holds, so only whether it landed is kept here.
  const readOlder = () => {
    const before = page?.earlier;

    if (before === undefined || older === HISTORY_READ.READING) return;

    // Note that an older page read under a kept history would be dropped as the history's first answer takes its place whole.
    if (read.standing === HELD_STANDING.KEPT) return;
    setOlder(HISTORY_READ.READING);
    acts[ACT_KIND.TASKS_REVISIONS]({ taskId, before }).then(
      (answer) => setOlder("failure" in answer ? HISTORY_READ.FAILED : HISTORY_READ.READY),
      () => setOlder(HISTORY_READ.FAILED),
    );
  };

  return {
    read,
    retry: () => void acts[ACT_KIND.TASKS_HISTORY_RETRY]({ taskId }).catch(retryLost),
    older,
    readOlder,
    readerId,
  };
}

/** One version of a task's description, read by its number: reading, failed, or its content. */
export function useTaskVersion(taskId: string, seq: number) {
  const acts = useHostActs();

  return useQuery({
    queryKey: ["task-version", taskId, seq],
    queryFn: (): Promise<TasksRevisionAnswer> => acts[ACT_KIND.TASKS_REVISION]({ taskId, seq }),
    retry: false,
  });
}
