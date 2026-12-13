import { sandboxVcpusOf } from "@repo/features/sandbox-size";
import {
  sandboxSizable,
  type WorkspaceSandboxSizeAnswer,
} from "@repo/features/workspace-sandbox-size-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import type { SandboxVcpus } from "@repo/wire";
import { type QueryClient, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { askAct, sendAct } from "./act.js";
import { sandboxSizeHeldQuery, sandboxSizeRetryMutation, useHeld } from "./live-reads.js";
import { QUERY_ROOT } from "./query-keys.js";

export function sandboxSizeQuery(workspaceId: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_SANDBOX_SIZE, workspaceId],
    queryFn: () => askAct(ACT_KIND.WORKSPACE_SANDBOX_SIZE_READ, { workspaceId }),
    retry: false,
  });
}

export interface SandboxSizeRead {
  readonly read: boolean;
  readonly vcpus: SandboxVcpus | undefined;
  readonly sizable: boolean;
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => void;
}

function vcpusOf(answer: WorkspaceSandboxSizeAnswer | undefined): SandboxVcpus | undefined {
  return answer === undefined ? undefined : sandboxVcpusOf(String(answer.vcpus));
}

export function useSandboxSize(workspaceId: string, wanted = true): SandboxSizeRead {
  const held = useHeld(sandboxSizeHeldQuery(wanted ? workspaceId : undefined));
  const { mutate: retryHeld } = useMutation(sandboxSizeRetryMutation());
  const answer = heldValue(held);

  return {
    read: answer !== undefined,
    vcpus: vcpusOf(answer),
    sizable: answer === undefined || sandboxSizable(answer),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    error: held,
    retry: () => retryHeld({ workspaceId }),
  };
}

async function drawAnswer(
  queries: QueryClient,
  workspaceId: string,
  answer: WorkspaceSandboxSizeAnswer,
): Promise<void> {
  const { queryKey } = sandboxSizeQuery(workspaceId);
  await queries.cancelQueries({ queryKey, exact: true });
  queries.setQueryData(queryKey, answer);
}

export function useChooseSandboxSize(workspaceId: string) {
  const queries = useQueryClient();

  return useMutation({
    mutationFn: (vcpus: SandboxVcpus) =>
      sendAct(ACT_KIND.WORKSPACE_SANDBOX_SIZE_PUT, { workspaceId, vcpus }),
    onSuccess: (answer) => drawAnswer(queries, workspaceId, answer),
  });
}
