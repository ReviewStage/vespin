import { Effect, Option, Redacted } from "effect";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, hostedKeyRing, keyRingMiddleware } from "../orpc/base.js";
import {
  deleteWorkspaceVariable,
  listWorkspaceEnvironment,
  putWorkspaceVariable,
  saveWorkspaceVariables,
} from "./workspace-environment.js";

const ringIfHeld = Effect.map(Effect.option(hostedKeyRing), Option.getOrUndefined);

export interface WorkspaceEnvironmentProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function workspaceEnvironmentProcedures(seams: WorkspaceEnvironmentProcedureSeams) {
  const signedIn = hosted.workspaceEnvironment.use(accountMiddleware(seams.resolveUserId));
  const keyed = signedIn.use(keyRingMiddleware);

  return {
    list: signedIn.list.effect(function* ({ input, context: { userId } }) {
      return yield* listWorkspaceEnvironment(yield* ringIfHeld, userId, input.workspaceId);
    }),

    put: keyed.put.effect(function* ({ input: { value, ...variable }, context: { userId, ring } }) {
      return yield* putWorkspaceVariable(ring, userId, variable, Redacted.make(value));
    }),

    save: keyed.save.effect(function* ({ input, context: { userId, ring } }) {
      return yield* saveWorkspaceVariables(ring, userId, input);
    }),

    delete: signedIn.delete.effect(function* ({ input, context: { userId } }) {
      return yield* deleteWorkspaceVariable(yield* ringIfHeld, userId, input);
    }),
  };
}
