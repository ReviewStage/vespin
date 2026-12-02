/**
 * handed-agent.ts -- the agent a page hands the sheet it opens over that agent, so the sheet draws it on its first frame while its own read of the agent is still on its way.
 *
 * A sheet reads its agent by id (`useShownAgentRead`): the list's row, a
 * live query over the phone's kept rows that answers a few frames after the
 * sheet mounts, or for an agent the list doesn't hold, its own read once the
 * list answered. So Manager Settings said it was reading the Manager over a
 * chat that already drew it. The page that opens the sheet already draws the
 * agent, so it hands it over as it opens it (`useHandAgent`), and the sheet
 * draws it only until its own read settles, which always wins, a Manager
 * deleted or refused since among it. One agent is held at a time, the last
 * handed, since one sheet opens at a time; only for the account that handed
 * it; and only once, by the sheet it was handed to, within a few seconds of
 * the hand, so a link opening the sheet later, after a sign-out or a switch,
 * never draws what an earlier session handed.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

/** How long a hand waits for the sheet it opens, in milliseconds: well past a push's mount, and far short of any sign-out and back. */
const HAND_LIFE_MILLIS = 3000;

/** The agent the last door handed over, as it drew it then, the account it drew it for, and when. */
interface Handed {
  readonly accountId: string;
  readonly agent: FollowedAgent;
  readonly at: number;
}

/** The last hand; none before any door handed an agent. */
let handed: Handed | undefined;

/** Whether a hand made at `at` is still waiting for its sheet; never one the clock stands before, as after the device's clock was set back. */
function handedLately(at: number): boolean {
  const age = Date.now() - at;

  return age >= 0 && age <= HAND_LIFE_MILLIS;
}

/** Lets go of any hand as the session ends, beside the app's other sign-out clears, so no sheet of a later session draws it. */
export function useHandedAgentSignOut(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) handed = undefined;
  }, [signedIn]);
}

/** The account signed in, which a hand is held for; none while signed out. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** Hands an agent as the page draws it to the sheet a door opens over it next, for the account signed in; nothing while none is. */
export function useHandAgent(): (agent: FollowedAgent) => void {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useCallback(
    (agent) => {
      handed = accountId === undefined ? undefined : { accountId, agent, at: Date.now() };
    },
    [accountId],
  );
}

/**
 * The agent handed for the id `agentId` names, as it stood when the sheet
 * opened; none where the door handed none, handed another agent, or handed
 * it for another account than the one signed in. Note that it is read once,
 * as the sheet mounts, so a later door's hand never moves a sheet already
 * open.
 */
export function useHandedAgent(agentId: string): FollowedAgent | undefined {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const [taken] = useState(() =>
    handed !== undefined &&
    handed.accountId === accountId &&
    handed.agent.id === agentId &&
    handedLately(handed.at)
      ? handed
      : undefined,
  );

  // Note that a hand is taken once: the sheet that took it lets it go, so no later open draws from it.
  useEffect(() => {
    if (taken !== undefined && handed === taken) handed = undefined;
  }, [taken]);

  return taken?.agent;
}
