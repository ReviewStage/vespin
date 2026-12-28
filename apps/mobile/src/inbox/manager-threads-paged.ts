import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId, selectSyncApplied } from "@repo/host/app-state-reads";
import type { ActPortClient } from "@repo/host/contract";
import { HELD_STANDING } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import type { ManagerThreadsHeld } from "./use-manager-threads.js";

export const selectMessagesApplied = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

export function threadRowsKey(accountId: string) {
  return { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: accountId } as const;
}

const NO_THREADS: readonly ManagerThreadView[] = [];

export interface ManagerThreadsPaged {
  readonly threads: readonly ManagerThreadView[];
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
}

type PageEnd = number | ManagerThreadsPageView;

interface ThreadsEnd {
  readonly accountId: string;
  readonly held: number;
}

type OlderThreadActs = Pick<
  ActPortClient,
  typeof ACT_KIND.POOL_ROWS_OLDER | typeof ACT_KIND.AGENTS_MANAGER_THREADS_OLDER
>;

export function useManagerThreadsPagedOver(
  acts: OlderThreadActs,
  held: ManagerThreadsHeld | undefined,
): ManagerThreadsPaged {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const fromDevice = useQuery({ ...appStateQuery, select: selectMessagesApplied }).data === true;
  const page = held?.page;
  const before = page?.before;
  const asked = useRef<PageEnd | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<PageEnd | undefined>(undefined);
  const [reached, setReached] = useState<ThreadsEnd | undefined>(undefined);
  const count = page?.threads.length ?? 0;
  const ended = reached?.accountId === accountId ? reached : undefined;

  if (ended !== undefined && count !== ended.held)
    setReached(count < ended.held ? undefined : { ...ended, held: count });

  const deviceEnd =
    held?.standing === HELD_STANDING.LIVE && accountId !== undefined && ended === undefined
      ? page
      : undefined;

  const end = fromDevice ? deviceEnd : before;

  const readOlder = useCallback(async () => {
    if (!fromDevice) {
      return (
        before !== undefined &&
        "failure" in (await acts[ACT_KIND.AGENTS_MANAGER_THREADS_OLDER]({ before }))
      );
    }

    if (accountId === undefined) return false;
    const { more } = await acts[ACT_KIND.POOL_ROWS_OLDER](threadRowsKey(accountId));

    if (!more) setReached({ accountId, held: count });

    return false;
  }, [acts, accountId, fromDevice, before, count]);

  const ask = useCallback(
    (at: PageEnd) => {
      asked.current = at;
      setFailedAt(undefined);
      readOlder().then(
        (failed) => {
          if (failed && asked.current === at) setFailedAt(at);
        },
        (cause: unknown) => {
          console.error("An older page of the Manager threads was not read.", cause);

          if (asked.current === at) setFailedAt(at);
        },
      );
    },
    [readOlder],
  );

  const onAtEnd = useCallback(
    (atEnd: boolean) => {
      if (!atEnd) {
        asked.current = undefined;

        return;
      }

      if (end === undefined || asked.current === end) return;
      ask(end);
    },
    [ask, end],
  );

  const retryOlder = useCallback(() => {
    if (end !== undefined) ask(end);
  }, [ask, end]);

  return {
    threads: page?.threads ?? NO_THREADS,
    onAtEnd: end === undefined ? undefined : onAtEnd,
    retryOlder: end !== undefined && failedAt === end ? retryOlder : undefined,
  };
}
