/**
 * handed-agent.ts -- the agent a page hands the sheet it opens over that agent, so the sheet draws it on its first frame while its own read of the agent is still on its way.
 *
 * A sheet reads its agent by id (`useShownAgentRead`): the list's row, a
 * live query over the phone's kept rows that answers a few frames after the
 * sheet mounts, or for an agent the list doesn't hold, its own read once the
 * list answered. So Manager Settings said it was reading the Manager over a
 * chat that already drew it. The page that opens the sheet already draws the
 * agent, so it hands it over as it opens it (`handAgent`), and the sheet
 * draws it until its own read holds the agent, which always wins once it
 * stands. One agent is held at a time, the last handed, since one sheet
 * opens at a time.
 */

import type { FollowedAgent } from "@repo/host/app-state-reads";
import { useState } from "react";

/** The agent the last door handed over, as it drew it then; none before any door handed one. */
let handed: FollowedAgent | undefined;

/** Hands `agent` as the page drew it to the sheet a door opens over it next. */
export function handAgent(agent: FollowedAgent): void {
  handed = agent;
}

/**
 * The agent handed for the id `agentId` names, as it stood when the sheet
 * opened; none where the door handed none, or handed another agent. Note
 * that it is read once, as the sheet mounts, so a later door's hand never
 * moves a sheet already open.
 */
export function useHandedAgent(agentId: string): FollowedAgent | undefined {
  const [held] = useState(() => (handed?.id === agentId ? handed : undefined));

  return held;
}
