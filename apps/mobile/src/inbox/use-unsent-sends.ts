import { messageRefusalWords } from "@repo/features/agent-refusal-words";
import {
  UNSENT_SEND_KIND,
  type UnsentSendsSummary,
  unsentSendsOf,
} from "@repo/features/unsent-sends";
import type { AppQueuedMessageSend } from "@repo/host/app-state";
import { selectAccountId, selectMessageSends } from "@repo/host/app-state-reads";

import { useMemo } from "react";
import { useAppState } from "../host/use-app-state.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";
import { useUndelivered } from "./undelivered.js";

const NO_QUEUED: readonly AppQueuedMessageSend[] = [];

export function useUnsentSends(): UnsentSendsSummary {
  const sends = useAppState(selectMessageSends);

  const accountId = useAppState(selectAccountId);

  const undelivered = useUndelivered(accountId);

  const refusedAgentIds = useMemo(
    () => [
      ...new Set(
        (sends?.refused ?? []).flatMap((send) =>
          send.kind === UNSENT_SEND_KIND.CHAT_SEND ? [send.agentId] : [],
        ),
      ),
    ],
    [sends?.refused],
  );

  const refusedAgents = useAgentRowsOf(refusedAgentIds);

  return useMemo(
    () =>
      unsentSendsOf({
        queued: sends?.queued ?? NO_QUEUED,
        refused: sends?.refused,
        undelivered,
        refusedWhy: (send) =>
          messageRefusalWords(
            send,
            send.kind === UNSENT_SEND_KIND.CHAT_SEND
              ? refusedAgents.find((agent) => agent.id === send.agentId)
              : undefined,
            accountId,
          ),
      }),
    [sends, undelivered, refusedAgents, accountId],
  );
}
