import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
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
import { workspaceAs } from "./workspace-access.js";

export function experimentRead(reach: SettingReach, experiment: Experiment) {
  if (isWorkspaceExperiment(experiment)) {
    return Effect.map(
      workspaceAs(reach.db, reach.workspaceId, WORKSPACE_ROLE.MEMBER),
      ({ workspace }) => workspaceExperimentChoicesFrom(workspace.experiments)[experiment] === true,
    );
  }

  return Effect.map(
    readOwnPreferences(accountProcedureSeams(), reach.db, reach.workspaceId),
    (snapshot) => experimentSwitchOn(snapshot.experiments, experiment),
  );
}

export const experimentWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SettingReach,
  experiment: Experiment,
  on: boolean,
) {
  if (isWorkspaceExperiment(experiment)) {
    const scoped = yield* workspaceAs(reach.db, reach.workspaceId, WORKSPACE_ROLE.ADMIN);

    return yield* Effect.asVoid(
      hostedStoreOrUnavailable(setWorkspaceExperiment(scoped, { experiment, on })),
    );
  }

  const experiments = Object.fromEntries(experimentFlags(experiment).map((flag) => [flag, on]));

  return yield* Effect.asVoid(
    writeOwnPreferences(accountProcedureSeams(), reach.db, {
      workspaceId: reach.workspaceId,
      experiments,
    }),
  );
});
