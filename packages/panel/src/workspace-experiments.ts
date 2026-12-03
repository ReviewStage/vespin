import type { AppStateSnapshot } from "@repo/host/app-state";
import { workspaceExperimentChoices, workspaceExperimentOnIn } from "@repo/host/app-state-reads";
import {
  DESCRIPTIONS_GRADUATED_AT,
  type ExperimentChoices,
  experimentsIn,
  GRADUATED_WORKSPACE_EXPERIMENT,
  NO_EXPERIMENTS,
  type WorkspaceExperiment,
} from "@repo/settings";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { appStateQuery, selectStoredExperimentChoices } from "./use-app-state.js";

export function useWorkspaceExperiment(
  workspaceId: string | undefined,
  experiment: WorkspaceExperiment,
): boolean {
  const select = useCallback(
    (state: AppStateSnapshot) => workspaceExperimentOnIn(state, workspaceId, experiment),
    [workspaceId, experiment],
  );

  return useQuery({ ...appStateQuery, select }).data === true;
}

export function useDescriptionsDatedFrom(workspaceId: string | undefined): number {
  const select = useCallback(
    (state: AppStateSnapshot) => {
      const choice = state.tasks.workspaces
        .find((each) => each.id === workspaceId)
        ?.experiments?.find(
          (each) => each.experiment === GRADUATED_WORKSPACE_EXPERIMENT.DESCRIPTIONS,
        );

      return choice?.on === true ? choice.changedAt : DESCRIPTIONS_GRADUATED_AT;
    },
    [workspaceId],
  );

  return useQuery({ ...appStateQuery, select }).data ?? DESCRIPTIONS_GRADUATED_AT;
}

export function useExperimentsIn(workspaceId: string | undefined): ExperimentChoices {
  const select = useCallback(
    (state: AppStateSnapshot) =>
      experimentsIn(
        selectStoredExperimentChoices(state),
        workspaceExperimentChoices(state.tasks.workspaces, workspaceId),
      ),
    [workspaceId],
  );

  return useQuery({ ...appStateQuery, select }).data ?? NO_EXPERIMENTS;
}
