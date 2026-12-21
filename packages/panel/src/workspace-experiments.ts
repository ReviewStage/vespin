import type { AppStateSnapshot } from "@repo/host/app-state";
import { workspaceExperimentChoices } from "@repo/host/app-state-reads";
import { type ExperimentChoices, experimentsIn, NO_EXPERIMENTS } from "@repo/settings";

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
