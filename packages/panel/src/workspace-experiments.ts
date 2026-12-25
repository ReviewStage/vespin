import type { AppStateSnapshot } from "@repo/host/app-state";
import { workspaceExperimentChoices } from "@repo/host/app-state-reads";
import {
  EXPERIMENT,
  type ExperimentChoices,
  experimentOn,
  experimentsIn,
  NO_EXPERIMENTS,
} from "@repo/settings";

import { useCallback } from "react";
import { selectStoredExperimentChoices, useAppStateSlice } from "./use-app-state.js";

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

export function useGrokBuildIn(workspaceId: string | undefined): boolean {
  return experimentOn(useExperimentsIn(workspaceId), EXPERIMENT.GROK_BUILD);
}
