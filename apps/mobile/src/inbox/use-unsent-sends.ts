import { signedInAccountId } from "@repo/credentials/snapshot";
import { type UnsentSendsSummary, unsentSendsOf } from "@repo/features/unsent-sends";
import type { AppQueuedMessageSend } from "@repo/host/app-state";
import { selectMessageSends, selectQueuedMessageSends } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useUndelivered } from "./undelivered.js";
import { refusedWords } from "./use-thread-answer.js";

const NO_QUEUED: readonly AppQueuedMessageSend[] = [];

export function useQueuedMessageSends(): readonly AppQueuedMessageSend[] {
  const { data } = useQuery({ ...appStateQuery, select: selectQueuedMessageSends });

  return data ?? NO_QUEUED;
}

export function useIsMessageSendQueued(key: string): boolean {
  const queued = useQueuedMessageSends();

  return useMemo(() => queued.some((send) => send.key === key), [queued, key]);
}

export function useUnsentSends(): UnsentSendsSummary {
  const { data: sends } = useQuery({ ...appStateQuery, select: selectMessageSends });

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const undelivered = useUndelivered(accountId);

  return useMemo(
    () =>
      unsentSendsOf({
        queued: sends?.queued ?? NO_QUEUED,
        refused: sends?.refused,
        undelivered,
        refusedWhy: refusedWords,
      }),
    [sends, undelivered],
  );
}
