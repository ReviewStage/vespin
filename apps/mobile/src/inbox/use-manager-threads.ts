import { signedInAccountId } from "@repo/credentials/snapshot";
import type {
  ManagerThreadsPageView,
  ManagerThreadView,
} from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectManagerThreads } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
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
  readonly threads: readonly ManagerThreadView[];
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
}

export function useManagerThreadsPaged(
  page: ManagerThreadsPageView | undefined,
): ManagerThreadsPaged {
  const acts = useHostActs();
  const before = page?.before;
  const asked = useRef<number | undefined>(undefined);
  const [failedAt, setFailedAt] = useState<number | undefined>(undefined);

  const threads = page?.threads ?? NO_THREADS;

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
