import type { ChiefOfStaffRoundsPutParams } from "@repo/features/agent-view";
import type { RoundsStanding } from "@repo/features/chief-of-staff-rounds-words";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { askAct } from "./act.js";
import { QUERY_ROOT } from "./query-keys.js";
import { selectExperiment, useAppStateSlice } from "./use-app-state.js";

const ROUNDS_READ_EVERY_MS = 5 * 60 * 1000;

type RoundsAnswer = RoundsStanding | { readonly failure: string };

function standingOf(answer: RoundsAnswer | undefined): RoundsStanding | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer;
}

function roundsQuery(agentId: string, wanted: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CHIEF_OF_STAFF_ROUNDS, agentId],
    queryFn: (): Promise<RoundsAnswer> => askAct(ACT_KIND.CHIEF_OF_STAFF_ROUNDS_READ, { agentId }),
    enabled: wanted,
    retry: false,
    refetchOnWindowFocus: "always",
    refetchInterval: ROUNDS_READ_EVERY_MS,
  });
}

const SELECT_ROUNDS = selectExperiment(EXPERIMENT.CHIEF_OF_STAFF_ROUNDS);

export function useRoundsOn(): boolean {
  return useAppStateSlice(SELECT_ROUNDS) === true;
}

export interface RoundsRead {
  readonly standing: RoundsStanding | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useRounds(agentId: string, wanted: boolean): RoundsRead {
  const read = useQuery(roundsQuery(agentId, wanted));
  const standing = standingOf(read.data);

  return {
    standing,
    failed: read.isError || (read.data !== undefined && standing === undefined),
    retry: () => void read.refetch(),
  };
}

export function useChangeRounds(agentId: string) {
  const queries = useQueryClient();

  return useMutation({
    mutationKey: [ACT_KIND.CHIEF_OF_STAFF_ROUNDS_PUT, agentId],
    mutationFn: async (
      change: Omit<ChiefOfStaffRoundsPutParams, "agentId">,
    ): Promise<RoundsStanding> => {
      const answer: RoundsAnswer = await askAct(ACT_KIND.CHIEF_OF_STAFF_ROUNDS_PUT, {
        agentId,
        ...change,
      });

      if ("failure" in answer) throw new Error(answer.failure);

      return answer;
    },
    onSuccess: () =>
      queries.invalidateQueries({ queryKey: roundsQuery(agentId, true).queryKey, exact: true }),
  });
}
