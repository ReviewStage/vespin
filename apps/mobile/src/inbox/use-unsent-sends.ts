import { signedInAccountId } from "@repo/credentials/snapshot";
import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { type UnsentSendsSummary, unsentSendsOf } from "@repo/features/unsent-sends";
import type { AppQueuedMessageSend } from "@repo/host/app-state";
import { selectMessageSends } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useUndelivered } from "./undelivered.js";

const NO_QUEUED: readonly AppQueuedMessageSend[] = [];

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
        refusedWhy: messageFailureWords,
      }),
    [sends, undelivered],
  );
}
