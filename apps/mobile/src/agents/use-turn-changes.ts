import type { AgentTurnChangesAnswerView } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldAnswer, heldValue } from "@repo/host/held-read";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo } from "react";
import { useHostActs, useHostFollow } from "../host/host-provider.js";
import { useHeld } from "../host/use-held.js";

export interface TurnChanges {
  readonly answer: AgentTurnChangesAnswerView | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useTurnChanges(agentId: string, messageId: string): TurnChanges {
  const acts = useHostActs();
  const follow = useHostFollow();
  useFocusEffect(
    useCallback(
      () =>
        follow(
          () => acts[ACT_KIND.AGENTS_TURN_CHANGES_FOLLOW]({ agentId, messageId }),
          () => undefined,
        ),
      [acts, follow, agentId, messageId],
    ),
  );

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) => state[LIVE_READ.AGENT_TURN_CHANGES][agentId]?.[messageId],
      [agentId, messageId],
    ),
  );

  return useMemo(() => {
    const read = heldAnswer(held);

    return {
      answer: heldValue(read),
      failed: read.standing === HELD_STANDING.NEVER_FAILED,
      retry: () =>
        void acts[ACT_KIND.AGENTS_TURN_CHANGES_RETRY]({ agentId, messageId }).catch((error) =>
          console.error("The turn's changes read did not land.", error),
        ),
    };
  }, [held, acts, agentId, messageId]);
}
