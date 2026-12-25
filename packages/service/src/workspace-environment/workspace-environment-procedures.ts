import { SETTINGS_SEARCH_ROW } from "@repo/settings/settings-anchors";
import { Redacted } from "effect";
import type { UserIdResolver } from "../http/http-effect.js";
import { settleWorkspaceSetupAsks } from "../inbox/setup-asks.js";
import { accountMiddleware, hosted, keyRingIfHeld, keyRingMiddleware } from "../orpc/base.js";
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
  const keyed = signedIn.use(keyRingMiddleware);

  return {
    list: signedIn.list.effect(function* ({ input, context: { userId } }) {
      return yield* listWorkspaceEnvironment(yield* keyRingIfHeld, userId, input.workspaceId);
    }),

    put: keyed.put.effect(function* ({ input: { value, ...variable }, context: { userId, ring } }) {
      const answer = yield* putWorkspaceVariable(ring, userId, variable, Redacted.make(value));
      yield* variablesSet(userId, variable.workspaceId);

      return answer;
    }),

    save: keyed.save.effect(function* ({ input, context: { userId, ring } }) {
      const answer = yield* saveWorkspaceVariables(ring, userId, input);
      yield* variablesSet(userId, input.workspaceId);

      return answer;
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { userId } }) {
      return yield* deleteWorkspaceVariable(yield* keyRingIfHeld, userId, input);
    }),
  };
}
