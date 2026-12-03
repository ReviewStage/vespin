import { signedInAccountId } from "@repo/credentials/snapshot";
import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectManagerThreads, selectWorkspaceExperiment } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export interface ManagerThreadsHeld {
  readonly page: ManagerThreadsPageView | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => void;
}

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

/**
 * Tells the account's Manager threads older than the page held to be read
 * as the reader reaches the end of a list of them
 * (`AGENTS_MANAGER_THREADS_OLDER`), which the host lays below the threads
 * it holds, so the counts and reminders read from them reach those threads
 * too. Only where Instant surfaces is on in `workspaceId`, the workspace the
 * list shows; none elsewhere, which reads the newest page alone, as before.
 * Note that each cursor is asked once while the end stands, and one that
 * failed only once the reader leaves the end and reaches it anew, since the
 * end is told again on every draw while it stands.
 */
export function useManagerThreadsAtEnd(
  page: ManagerThreadsPageView | undefined,
  workspaceId: string | undefined,
): ((atEnd: boolean) => void) | undefined {
  const acts = useHostActs();

  const instantSelect = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES),
    [workspaceId],
  );

  const { data: instant = false } = useQuery({ ...appStateQuery, select: instantSelect });
  const before = instant ? page?.before : undefined;
  const asked = useRef<number | undefined>(undefined);

  const onAtEnd = useCallback(
    (atEnd: boolean) => {
      if (!atEnd) {
        asked.current = undefined;

        return;
      }

      if (before === undefined || asked.current === before) return;
      asked.current = before;
      acts[ACT_KIND.AGENTS_MANAGER_THREADS_OLDER]({ before }).catch((cause: unknown) =>
        console.error("An older page of the Manager threads was not read.", cause),
      );
    },
    [acts, before],
  );

  return before === undefined ? undefined : onAtEnd;
}
