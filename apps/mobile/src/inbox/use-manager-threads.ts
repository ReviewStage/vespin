import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  MANAGER_THREADS_PAGE,
  type ManagerThreadsPageView,
  type ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectManagerThreads, selectWorkspaceExperiment } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { EXPERIMENT } from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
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

const NO_THREADS: readonly ManagerThreadView[] = [];

export interface ManagerThreadsPaged {
  /** The threads a list of them draws: every page read where Instant surfaces is on in its workspace, the newest page alone elsewhere, as before, since the account's threads are held whole across its workspaces and another's older pages may stand among them. */
  readonly threads: readonly ManagerThreadView[];
  /** Told whether the list's end stands on the screen, which reads the next older page; none where none is read. */
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  /** Reads the older page whose read failed again; none while none failed, as where the end stands with nothing to draw it shows no way on otherwise. */
  readonly retryOlder: (() => void) | undefined;
}

/**
 * The account's Manager threads as a list of them in `workspaceId` draws
 * them, and the read of threads older than those held as the reader
 * reaches the list's end (`AGENTS_MANAGER_THREADS_OLDER`), which the host
 * lays below the threads it holds, so the counts and reminders read from
 * them reach those threads too. Only where Instant surfaces is on in
 * `workspaceId`. Note that each cursor is asked once while the end stands,
 * and one that failed only once the reader leaves the end and reaches it
 * anew, or asks again (`retryOlder`), since the end is told again on every
 * draw while it stands.
 */
export function useManagerThreadsPaged(
  page: ManagerThreadsPageView | undefined,
  workspaceId: string | undefined,
): ManagerThreadsPaged {
  const acts = useHostActs();

  const instantSelect = useMemo(
    () => selectWorkspaceExperiment(workspaceId, EXPERIMENT.INSTANT_SURFACES),
    [workspaceId],
  );

  const { data: instant = false } = useQuery({ ...appStateQuery, select: instantSelect });
  const before = instant ? page?.before : undefined;
  const asked = useRef<number | undefined>(undefined);
  // Note that a failure is held by the cursor it failed at, so it stands only while the threads still end there.
  const [failedAt, setFailedAt] = useState<number | undefined>(undefined);

  const threads = useMemo(() => {
    const held = page?.threads ?? NO_THREADS;

    return instant ? held : held.slice(0, MANAGER_THREADS_PAGE);
  }, [page, instant]);

  const ask = useCallback(
    (at: number) => {
      asked.current = at;
      setFailedAt(undefined);
      acts[ACT_KIND.AGENTS_MANAGER_THREADS_OLDER]({ before: at }).then(
        (answer) => {
          if ("failure" in answer && asked.current === at) setFailedAt(at);
        },
        (cause: unknown) => {
          console.error("An older page of the Manager threads was not read.", cause);

          if (asked.current === at) setFailedAt(at);
        },
      );
    },
    [acts],
  );

  const onAtEnd = useCallback(
    (atEnd: boolean) => {
      if (!atEnd) {
        asked.current = undefined;

        return;
      }

      if (before === undefined || asked.current === before) return;
      ask(before);
    },
    [ask, before],
  );

  const retryOlder = useCallback(() => {
    if (before !== undefined) ask(before);
  }, [ask, before]);

  return {
    threads,
    onAtEnd: before === undefined ? undefined : onAtEnd,
    retryOlder: before !== undefined && failedAt === before ? retryOlder : undefined,
  };
}
