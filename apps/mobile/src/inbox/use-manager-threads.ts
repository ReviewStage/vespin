import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId, selectReaderThreads } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import {
  type ManagerThreadsPaged,
  threadRowsKey,
  useManagerThreadsPagedOver,
} from "./manager-threads-paged.js";

const notHeld = (): undefined => undefined;

export interface ManagerThreadsHeld {
  readonly page: ManagerThreadsPageView | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => void;
}

export function useManagerThreads(on = true): ManagerThreadsHeld {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  useLiveFollow(on ? accountId : undefined, (value) =>
    acts[ACT_KIND.POOL_ROWS_FOLLOW](threadRowsKey(value)),
  );

  const held = useHeld(accountId === undefined ? notHeld : selectReaderThreads(accountId));

  const retry = useCallback(() => {
    if (accountId === undefined) return;

    acts[ACT_KIND.POOL_ROWS_RETRY](threadRowsKey(accountId)).catch((cause: unknown) =>
      console.error("The Manager threads were not read again.", cause),
    );
  }, [acts, accountId]);

  return { page: heldValue(held), standing: held.standing, retry };
}

export function useManagerThreadsPaged(held: ManagerThreadsHeld | undefined): ManagerThreadsPaged {
  return useManagerThreadsPagedOver(useHostActs(), held);
}
