import { hostedOperations } from "@repo/features/contract";
import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Redacted } from "effect";
import type { UserIdResolver } from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted, hostedKeyRing, keyRingIfHeld } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  deleteWorkspaceVariable,
  listWorkspaceEnvironment,
  putWorkspaceVariable,
  saveWorkspaceVariables,
} from "./workspace-environment.js";

const variablesSet = (userId: string, workspaceId: string) =>
  settleWorkspaceSetupAsks(userId, workspaceId, SETTINGS_SEARCH_ROW.ENVIRONMENT_VARIABLES);

export interface WorkspaceEnvironmentProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceEnvironmentProcedures(seams: WorkspaceEnvironmentProcedureSeams) {
  const signedIn = hosted.workspaceEnvironment.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    list: handle(hostedOperations["workspaceEnvironment.list"], function* ({ input, userId }) {
      return yield* listWorkspaceEnvironment(yield* keyRingIfHeld, userId, input.workspaceId);
    }),

    put: handle(
      hostedOperations["workspaceEnvironment.put"],
      function* ({ input: { value, ...variable }, userId }) {
        const answer = yield* putWorkspaceVariable(
          yield* hostedKeyRing,
          userId,
          variable,
          Redacted.make(value),
        );

        yield* variablesSet(userId, variable.workspaceId);

        return answer;
      },
    ),

    save: handle(hostedOperations["workspaceEnvironment.save"], function* ({ input, userId }) {
      const answer = yield* saveWorkspaceVariables(yield* hostedKeyRing, userId, input);
      yield* variablesSet(userId, input.workspaceId);

      return answer;
    }),

    delete: handle(hostedOperations["workspaceEnvironment.delete"], function* ({ input, userId }) {
      return yield* deleteWorkspaceVariable(yield* keyRingIfHeld, userId, input);
    }),
  });
}
