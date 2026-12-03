import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  type HandedServer,
  handedServers,
  switchedServers,
} from "@repo/features/agent-servers-model";
import { ACT_KIND } from "@repo/host/acts";
import { type FollowedAgent, selectAccount, selectIntegrations } from "@repo/host/app-state-reads";
import { BUZZ, buzz } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useWrite } from "../use-write.js";
import { useFollowedAgent } from "./use-agent.js";

const SWITCH_FAILED = "The agent's MCP servers could not be switched.";

const NONE_OFF: readonly string[] = [];

export interface AgentServers {
  readonly servers: readonly HandedServer[];
  readonly read: boolean;
  readonly note: string | undefined;
  readonly toggle: (connection: string, on: boolean) => void;
}

export function useAgentServers(
  agentId: string,
  shown?: FollowedAgent | undefined,
): AgentServers {
  const acts = useHostActs();
  const send = useWrite();
  const followed = useFollowedAgent(agentId);
  const agent = followed ?? shown;
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  useLiveFollow(signedInAccountId(account), () => acts[ACT_KIND.INTEGRATIONS_FOLLOW]());
  const answer = useQuery({ ...appStateQuery, select: selectIntegrations }).data?.rows;
  const [note, setNote] = useState<string | undefined>(undefined);
  const writes = useRef(0);
  const disabled = agent?.disabledServers ?? NONE_OFF;

  const servers = useMemo(
    () => (answer === undefined ? [] : handedServers(answer, disabled)),
    [answer, disabled],
  );

  return {
    servers,
    read: answer !== undefined,
    note,
    toggle: (connection, on) => {
      if (agent === undefined) return;
      writes.current += 1;
      const write = writes.current;
      setNote(undefined);
      buzz(BUZZ.SELECTION);
      const disabledServers = switchedServers(disabled, connection, on);
      send(
        () => acts[ACT_KIND.AGENTS_SERVERS]({ agentId, disabledServers: [...disabledServers] }),
        {
          refused: (answered) => ("failure" in answered ? SWITCH_FAILED : undefined),
          unanswered: SWITCH_FAILED,
          inPlace: (words) => {
            if (write === writes.current) setNote(words);
          },
        },
      );
    },
  };
}
