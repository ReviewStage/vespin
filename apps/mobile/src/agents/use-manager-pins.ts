import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { ACT_KIND } from "@repo/host/acts";
import { selectManagerChatPins } from "@repo/host/app-state-reads";
import { type HeldStanding, heldValue } from "@repo/host/held-read";
import { useCallback, useMemo } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

const notHeld = () => undefined;

export interface ManagerPinsHeld {
  readonly threads: readonly ManagerThreadView[] | undefined;
  readonly standing: HeldStanding;
  readonly retry: () => Promise<void>;
}

export function useManagerPins(managerId: string | undefined): ManagerPinsHeld {
  const acts = useHostActs();
  useLiveFollow(managerId, (agentId) =>
    acts[ACT_KIND.AGENTS_MANAGER_CHAT_PINS_FOLLOW]({ agentId }),
  );

  const select = useMemo(
    () => (managerId === undefined ? notHeld : selectManagerChatPins(managerId)),
    [managerId],
  );

  const held = useHeld(select);

  const retry = useCallback(async () => {
    if (managerId === undefined) return;

    try {
      await acts[ACT_KIND.AGENTS_MANAGER_CHAT_PINS_RETRY]({ agentId: managerId });
    } catch (cause) {
      console.error("The Manager's pinned threads were not read again.", cause);
    }
  }, [acts, managerId]);

  return { threads: heldValue(held)?.threads, standing: held.standing, retry };
}
