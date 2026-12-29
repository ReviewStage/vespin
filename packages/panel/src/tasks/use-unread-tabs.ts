import { agentTab, type StripTab } from "@repo/ui/tab-strip-model";
import { useMemo } from "react";
import { selectUnseenAgents, useAppStateSlice } from "../use-app-state.js";

const NO_UNREAD_TABS: readonly StripTab[] = [];

export function useUnreadTabs(): readonly StripTab[] {
  const unseen = useAppStateSlice(selectUnseenAgents);

  return useMemo(() => unseen?.map((agent) => agentTab(agent)) ?? NO_UNREAD_TABS, [unseen]);
}
