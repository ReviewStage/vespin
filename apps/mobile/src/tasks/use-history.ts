import {
  type DescriptionRevisionsAnswer,
  HISTORY_READ,
  taskRevisionKey,
} from "@repo/features/task-wire";
import type { TasksRevisionAnswer } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  taskHistoryQuery,
  useAppState,
  useHostActs,
  useRead,
  useTransportLiveRead,
} from "@repo/host/react";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

type HistoryRead = (typeof HISTORY_READ)[keyof typeof HISTORY_READ];

export interface TaskHistory {
  readonly read: HeldRead<DescriptionRevisionsAnswer>;
  readonly retry: () => void;
  readonly older: HistoryRead | undefined;
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly readerId: string | undefined;
}

export interface NewestVersion {
  readonly seq: number | undefined;
  readonly kept: boolean;
}

export function useNewestVersion(taskId: string): NewestVersion {
  const read = useRead(taskHistoryQuery(taskId, { rests: true }));

  return { seq: heldValue(read)?.revisions[0]?.seq, kept: read.standing === HELD_STANDING.KEPT };
}

export function useTaskHistory(taskId: string): TaskHistory {
  const acts = useHostActs();
  const [older, setOlder] = useState<HistoryRead | undefined>(undefined);
  const { held: read, retry } = useTransportLiveRead(taskHistoryQuery(taskId));

  const readerId = useAppState(selectAccountId);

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
  useLayoutEffect(() => {
    latest.current = { readOlder, older, before: page?.earlier };
  });
  const pagedFrom = useRef<number | undefined>(undefined);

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
    retry,
    older,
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
