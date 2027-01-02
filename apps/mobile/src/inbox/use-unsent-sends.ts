import { messageRefusalWords } from "@repo/features/agent-refusal-words";
import { UNSENT_SEND_KIND, type UnsentSend, unsentSendsOf } from "@repo/features/unsent-sends";
import { selectAccountId, selectRefusedMessageSends } from "@repo/host/app-state-reads";

import { useMemo } from "react";
import { useAppState } from "../host/use-app-state.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";
import { useUndelivered } from "./undelivered.js";

export function useUnsentSends(): readonly UnsentSend[] {
  const refused = useAppState(selectRefusedMessageSends);

  const accountId = useAppState(selectAccountId);

  const undelivered = useUndelivered(accountId);

  const refusedAgentIds = useMemo(
    () => [
      ...new Set(
        (refused ?? []).flatMap((send) =>
          send.kind === UNSENT_SEND_KIND.CHAT_SEND ? [send.agentId] : [],
        ),
      ),
    ],
    [refused],
  );

  const refusedAgents = useAgentRowsOf(refusedAgentIds);

  return useMemo(
    () =>
      unsentSendsOf({
        refused,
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
    [refused, undelivered, refusedAgents, accountId],
  );
}
