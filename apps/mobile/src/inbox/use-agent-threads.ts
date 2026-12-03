import { type AgentThreadsLine, agentThreadsLine } from "@repo/features/inbox-list-model";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsIn } from "./inbox-groups.js";
import { useInboxShown } from "./inbox-shown.js";
import { useSendsDrawnOnRows } from "./use-thread-answer.js";

export function useAgentThreadsLine(agentId: string): AgentThreadsLine | undefined {
  const reach = useMemo((): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId }), [agentId]);
  const groups = useSendsDrawnOnRows(useInboxGroupsIn(undefined, reach));
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const shown = useInboxShown();
  const now = useMinute();

  return useMemo(
    () =>
      shown
        ? agentThreadsLine(
            groups.flatMap((group) => group.items),
            agentId,
            readerId,
            now,
          )
        : undefined,
    [shown, groups, agentId, readerId, now],
  );
}
