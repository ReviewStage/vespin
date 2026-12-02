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
 * handed, since one sheet opens at a time, and only for the account that
 * handed it, so a link opening the sheet after a switch never draws another
 * account's agent.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

/** The agent the last door handed over, as it drew it then, and the account it drew it for. */
interface Handed {
  readonly accountId: string;
  readonly agent: FollowedAgent;
}

/** The last hand; none before any door handed an agent. */
let handed: Handed | undefined;

/** The account signed in, which a hand is held for; none while signed out. */
function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

/** Hands an agent as the page draws it to the sheet a door opens over it next, for the account signed in; nothing while none is. */
export function useHandAgent(): (agent: FollowedAgent) => void {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useCallback(
    (agent) => {
      handed = accountId === undefined ? undefined : { accountId, agent };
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

  const [held] = useState(() =>
    handed !== undefined && handed.accountId === accountId && handed.agent.id === agentId
      ? handed.agent
      : undefined,
  );

  return held;
}
