import type { WorkspaceMachine } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { useQuery } from "@tanstack/react-query";
import { Duration } from "effect";
import { useHostActs } from "./host/host-provider.js";

const QUERY_ROOT = { MEMBER_MACHINES: "workspace-member-machines" } as const;

const FRESH_FOR = Duration.seconds(30);

export function useMemberMachines(
  workspaceId: string | undefined,
): readonly WorkspaceMachine[] | undefined {
  const acts = useHostActs();

  const { data } = useQuery({
    queryKey: [QUERY_ROOT.MEMBER_MACHINES, workspaceId],
    enabled: workspaceId !== undefined,
    queryFn: () => acts[ACT_KIND.WORKSPACE_MACHINES_READ]({ workspaceId: workspaceId ?? "" }),
    staleTime: Duration.toMillis(FRESH_FOR),
    refetchInterval: Duration.toMillis(FRESH_FOR),
    retry: false,
  });

  return data?.machines;
}
