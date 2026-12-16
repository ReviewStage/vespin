import type { AppStateSnapshot } from "@repo/host/app-state";
import { workspaceExperimentChoices } from "@repo/host/app-state-reads";
import {
  DESCRIPTIONS_GRADUATED_AT,
  type ExperimentChoices,
  experimentsIn,
  GRADUATED_WORKSPACE_EXPERIMENT,
  NO_EXPERIMENTS,
} from "@repo/settings";

import { useCallback } from "react";
import { selectStoredExperimentChoices, useAppStateSlice } from "./use-app-state.js";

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

  return useAppStateSlice(select) ?? DESCRIPTIONS_GRADUATED_AT;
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

  return useAppStateSlice(select) ?? NO_EXPERIMENTS;
}
