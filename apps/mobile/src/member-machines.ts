import type { WorkspaceMachine, WorkspaceMachinesAnswer } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Duration } from "effect";
import { useHostActs } from "./host/host-provider.js";

const QUERY_ROOT = { MEMBER_MACHINES: "workspace-member-machines" } as const;

const FRESH_FOR = Duration.seconds(30);

function useMemberMachinesQuery(workspaceId: string | undefined) {
  const acts = useHostActs();

  return queryOptions({
    queryKey: [QUERY_ROOT.MEMBER_MACHINES, workspaceId],
    enabled: workspaceId !== undefined,
    queryFn: () => acts[ACT_KIND.WORKSPACE_MACHINES_READ]({ workspaceId: workspaceId ?? "" }),
    staleTime: Duration.toMillis(FRESH_FOR),
    refetchInterval: Duration.toMillis(FRESH_FOR),
    retry: false,
  });
}

export function useMemberMachines(
  workspaceId: string | undefined,
): readonly WorkspaceMachine[] | undefined {
  return useQuery(useMemberMachinesQuery(workspaceId)).data?.machines;
}

type MachineStanding = Pick<WorkspaceMachine, "id" | "platform" | "online">;

function standingsOf({ machines }: WorkspaceMachinesAnswer): readonly MachineStanding[] {
  return machines.map(({ id, platform, online }) => ({ id, platform, online }));
}

export function useHeldMachineStandings(
  workspaceId: string | undefined,
): readonly MachineStanding[] | undefined {
  return useQuery({
    ...useMemberMachinesQuery(workspaceId),
    enabled: false,
    select: standingsOf,
  }).data;
}
