// use-manager-threads.ts -- the Manager chat threads the reader is in, across every Manager, held while a screen reads them, and the thread a Manager's chat message stands in.

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectManagerThreads } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

/** The account signed in, whose threads the read holds; none while signed out. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** The reader's Manager threads as a screen draws them: the newest page, kept from the last session or live, and where the read stands (`heldRead`). */
export interface ManagerThreadsHeld {
  readonly page: ManagerThreadsPageView | undefined;
  readonly standing: HeldStanding;
  /** Reads the threads again after their first read failed, as Try again asks it. */
  readonly retry: () => void;
}

/**
 * The newest page of Manager chat threads the reader is in, followed for as
 * long as the screen stands and `on` holds, as the panel's live read holds
 * it (`LIVE_READ.MANAGER_THREADS`), keyed by the account; the page the
 * device kept from the last session draws until the service's replaces it.
 */
export function useManagerThreads(on = true): ManagerThreadsHeld {
  const acts = useHostActs();
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });
  useLiveFollow(on ? accountId : undefined, () => acts[ACT_KIND.AGENTS_MANAGER_THREADS_FOLLOW]());

  const select = useMemo(
    () => (accountId === undefined ? () => undefined : selectManagerThreads(accountId)),
    [accountId],
  );

  const held = useHeld(select);

  const retry = useCallback(() => {
    acts[ACT_KIND.AGENTS_MANAGER_THREADS_RETRY]().catch((cause: unknown) =>
      console.error("The Manager threads were not read again.", cause),
    );
  }, [acts]);

  return { page: heldValue(held), standing: held.standing, retry };
}

/** The root of the thread one of a Manager's chat messages stands in, as the page holds it: the message's own id where it is a thread's root, its thread's where it is one of the replies held; none where the page holds neither. */
export function threadRootOf(
  page: ManagerThreadsPageView | undefined,
  agentId: string,
  messageId: string,
): string | undefined {
  const thread = page?.threads.find(
    (each) =>
      each.agentId === agentId &&
      (each.rootId === messageId || each.replies.some((reply) => reply.id === messageId)),
  );

  return thread?.rootId;
}
