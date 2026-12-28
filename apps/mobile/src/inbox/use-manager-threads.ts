import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import {
  selectAccountId,
  selectReaderThreads,
  selectSyncApplied,
} from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

const selectMessagesApplied = selectSyncApplied(SYNC_FAMILY.MESSAGES.switch);

const notHeld = (): undefined => undefined;

function threadRowsKey(accountId: string) {
  return { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: accountId } as const;
}

export interface ManagerThreadsHeld {
  readonly page: ManagerThreadsPageView | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => void;
}

export function useManagerThreads(on = true): ManagerThreadsHeld {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const fromDevice = useQuery({ ...appStateQuery, select: selectMessagesApplied }).data === true;
  const followed = on ? accountId : undefined;

  useLiveFollow(fromDevice ? followed : undefined, (value) =>
    acts[ACT_KIND.POOL_ROWS_FOLLOW](threadRowsKey(value)),
  );
  useLiveFollow(fromDevice ? undefined : followed, () =>
    acts[ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW](),
  );

  const held = useHeld(accountId === undefined ? notHeld : selectReaderThreads(accountId));

  const retry = useCallback(() => {
    if (accountId === undefined) return;

    const read = fromDevice
      ? acts[ACT_KIND.POOL_ROWS_RETRY](threadRowsKey(accountId))
      : acts[ACT_KIND.AGENTS_MANAGER_THREADS_RETRY]();

    read.catch((cause: unknown) =>
      console.error("The Manager threads were not read again.", cause),
    );
  }, [acts, accountId, fromDevice]);

  return { page: heldValue(held), standing: held.standing, retry };
}

const NO_THREADS: readonly ManagerThreadView[] = [];

export interface ManagerThreadsPaged {
  readonly threads: readonly ManagerThreadView[];
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
}

type PageEnd = number | ManagerThreadsPageView;

export function useManagerThreadsPaged(held: ManagerThreadsHeld | undefined): ManagerThreadsPaged {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  const fromDevice = useQuery({ ...appStateQuery, select: selectMessagesApplied }).data === true;
  const page = held?.page;
  const before = page?.before;
  const asked = useRef<PageEnd | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<PageEnd | undefined>(undefined);
  const [endedAt, setEndedAt] = useState<ManagerThreadsPageView | undefined>(undefined);

  const deviceEnd =
    held?.standing === HELD_STANDING.LIVE && accountId !== undefined && endedAt !== page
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

    if (!more) setEndedAt(page);

    return false;
  }, [acts, accountId, fromDevice, before, page]);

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
