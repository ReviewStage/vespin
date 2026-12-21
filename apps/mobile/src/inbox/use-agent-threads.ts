import { type AgentThreadsLine, agentThreadsLine } from "@repo/features/inbox-list-model";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { INBOX_REACH, type InboxReach } from "@repo/host/inbox-rows";
import { useMinute } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxGroupsIn, useInboxGroupsRead } from "./inbox-groups.js";
import { useSendsDrawnOnRows } from "./use-thread-answer.js";

export function useAgentThreadsLine(agentId: string): AgentThreadsLine | undefined {
  const reach = useMemo((): InboxReach => ({ kind: INBOX_REACH.AGENT, agentId }), [agentId]);
  const attending = useSendsDrawnOnRows(useInboxGroupsIn(undefined));
  const own = useInboxGroupsRead(undefined, reach);
  const posted = useSendsDrawnOnRows(own.groups);
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const now = useMinute();
  const read = own.read;

  return useMemo(
    () =>
      agentThreadsLine(
        {
          attending: attending.flatMap((group) => group.items),
          posted: read ? posted.flatMap((group) => group.items) : undefined,
        },
        agentId,
        readerId,
        now,
      ),
    [attending, posted, read, agentId, readerId, now],
  );
}
