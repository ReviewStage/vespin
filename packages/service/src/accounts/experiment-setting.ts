import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import {
  type Experiment,
  experimentFlags,
  experimentSwitchOn,
  isWorkspaceExperiment,
  workspaceExperimentChoicesFrom,
} from "@repo/settings";
import { Effect } from "effect";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";
import { readOwnPreferences, writeOwnPreferences } from "./account-preferences.js";
import { accountProcedureSeams } from "./account-seams.js";
import type { SettingReach } from "./setting-writes.js";
import { answeredWorkspace, managedWorkspace } from "./workspace-access.js";

export function experimentRead(reach: SettingReach, experiment: Experiment) {
  if (isWorkspaceExperiment(experiment)) {
    return Effect.map(
      answeredWorkspace(reach.userId, reach.workspaceId),
      (workspace) => workspaceExperimentChoicesFrom(workspace.experiments)[experiment] === true,
    );
  }

  return Effect.map(
    readOwnPreferences(accountProcedureSeams(), reach.userId, reach.workspaceId),
    (snapshot) => experimentSwitchOn(snapshot.experiments, experiment),
  );
}

export const experimentWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SettingReach,
  experiment: Experiment,
  on: boolean,
) {
  if (isWorkspaceExperiment(experiment)) {
    const workspace = yield* managedWorkspace(reach.userId, reach.workspaceId);

    return yield* Effect.asVoid(
      hostedStoreOrUnavailable(
        setWorkspaceExperiment({ organizationId: workspace.id, experiment, on, by: reach.userId }),
      ),
    );
  }

  const experiments = Object.fromEntries(experimentFlags(experiment).map((flag) => [flag, on]));

  return yield* Effect.asVoid(
    writeOwnPreferences(accountProcedureSeams(), reach.userId, {
      workspaceId: reach.workspaceId,
      experiments,
    }),
  );
});
