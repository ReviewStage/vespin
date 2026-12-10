import type { AgentPage } from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMutation, useQuery } from "@tanstack/react-query";
import { shownAgentQuery, shownAgentRetryMutation, useHeld } from "../live-reads.js";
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
  const held = useHeld(shownAgentQuery(reading ? agentId : undefined));
  const { mutate: retryHeld } = useMutation(shownAgentRetryMutation());
  const answer = read.data;
  const answered = answer === undefined || "failure" in answer ? undefined : answer.agent;
  const readFailed = read.isError || (answer !== undefined && "failure" in answer);

  if (answered === undefined) {
    const standing = heldValue(held);
    const heldFailed = held.standing === HELD_STANDING.NEVER_FAILED;

    return {
      agent: standing,
      kept: standing !== undefined,
      confirmFailed: standing !== undefined && readFailed,
      failed: standing === undefined && (heldFailed || readFailed),
      cause: heldFailed && standing === undefined ? held.cause : agentPageFailure(read),
      retry: () => {
        retryHeld({ agentId });
        void read.refetch();
      },
    };
  }

  return {
    agent: answered,
    kept: false,
    confirmFailed: false,
    failed: readFailed,
    cause: agentPageFailure(read),
    retry: () => {
      retryHeld({ agentId });
      void read.refetch();
    },
  };
}
