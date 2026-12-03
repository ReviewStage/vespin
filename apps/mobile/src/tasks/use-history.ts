import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  type DescriptionRevisionsAnswer,
  HISTORY_READ,
  taskRevisionKey,
} from "@repo/features/task-wire";
import type { TasksRevisionAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { selectTaskHistory } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

type HistoryRead = (typeof HISTORY_READ)[keyof typeof HISTORY_READ];

export interface TaskHistory {
  readonly read: HeldRead<DescriptionRevisionsAnswer>;
  readonly retry: () => void;
  readonly older: HistoryRead | undefined;
  readOlder: () => void;
  /** Hears whether the last version drawn stands on the screen, as a list tells its end, and reads the page older than it as it comes, once for each page, a page that failed read again once the reader scrolls away and back. */
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly readerId: string | undefined;
}

function retryLost(cause: unknown): void {
  console.error("Reading the version history again did not go.", cause);
}

export interface NewestVersion {
  readonly seq: number | undefined;
  readonly kept: boolean;
}

export function useNewestVersion(taskId: string): NewestVersion {
  const read = useHeld(useMemo(() => selectTaskHistory(taskId), [taskId]));

  return { seq: heldValue(read)?.revisions[0]?.seq, kept: read.standing === HELD_STANDING.KEPT };
}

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

  const readOlder = (): boolean => {
    const before = page?.earlier;

    if (before === undefined || older === HISTORY_READ.READING) return false;

    if (read.standing === HELD_STANDING.KEPT) return false;
    setOlder(HISTORY_READ.READING);
    acts[ACT_KIND.TASKS_REVISIONS]({ taskId, before }).then(
      (answer) => setOlder("failure" in answer ? HISTORY_READ.FAILED : HISTORY_READ.READY),
      () => setOlder(HISTORY_READ.FAILED),
    );

    return true;
  };

  const latest = useRef({ readOlder, older, before: page?.earlier });
  // Note that it is laid as the frame commits, before the list's rows hear their end in their own effects, so a row that tells its end as the history moves reads where the history now stands.
  useLayoutEffect(() => {
    latest.current = { readOlder, older, before: page?.earlier };
  });
  /** The cursor of the page last read from the list's end, so the end told again before that page lands asks it no second time. */
  const pagedFrom = useRef<number | undefined>(undefined);

  // Note that it is the same function for good, because a list tells a new one's end gone and back on each draw.
  const onAtEnd = useCallback((atEnd: boolean) => {
    const now = latest.current;

    if (!atEnd) {
      if (now.older === HISTORY_READ.FAILED) pagedFrom.current = undefined;

      return;
    }

    if (now.before === undefined || now.before === pagedFrom.current) return;

    if (now.readOlder()) pagedFrom.current = now.before;
  }, []);

  return {
    read,
    retry: () => void acts[ACT_KIND.TASKS_HISTORY_RETRY]({ taskId }).catch(retryLost),
    older,
    readOlder,
    onAtEnd,
    readerId,
  };
}

export function useTaskVersion(
  taskId: string,
  seq: number,
  editedAt: number | undefined,
  name: string | undefined,
) {
  const acts = useHostActs();

  return useQuery({
    queryKey: taskRevisionKey(taskId, seq, editedAt, name),
    queryFn: (): Promise<TasksRevisionAnswer> => acts[ACT_KIND.TASKS_REVISION]({ taskId, seq }),
    retry: false,
  });
}
