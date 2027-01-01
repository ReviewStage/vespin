import type { AgentPage } from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { readFailed } from "@repo/features/read-failed";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { shownAgentQuery, useTransportLiveRead } from "@repo/host/react";
import { useQuery } from "@tanstack/react-query";
import { agentPageFailure, agentPageQueryOptions } from "../tasks/agent-reads.js";

export interface ManagerSettingsPage {
  readonly agent: AgentPage | undefined;
  readonly kept: boolean;
  readonly confirmFailed: boolean;
  readonly failed: boolean;
  readonly cause: FailureFacts | undefined;
  readonly retry: () => void;
}

export function useManagerSettingsPage(agentId: string, reading: boolean): ManagerSettingsPage {
  const read = useQuery({ ...agentPageQueryOptions(agentId), enabled: reading });

  const { held, retry: retryHeld } = useTransportLiveRead(
    shownAgentQuery(reading ? agentId : undefined),
  );

  const answer = read.data;
  const answered = answer === undefined || "failure" in answer ? undefined : answer.agent;
  const failed = readFailed(read);

  const standing = answered === undefined ? heldValue(held) : undefined;
  const agent = answered ?? standing;
  const heldFailed = held.standing === HELD_STANDING.NEVER_FAILED;

  return {
    agent,
    kept: standing !== undefined,
    confirmFailed: standing !== undefined && failed,
    failed: standing === undefined && (failed || (agent === undefined && heldFailed)),
    cause: agent === undefined && heldFailed ? held.cause : agentPageFailure(read),
    retry: () => {
      void retryHeld();
      void read.refetch();
    },
  };
}
