import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, keyRingIfHeld, keyRingMiddleware } from "../orpc/base.js";
import {
  deleteAgentVariable,
  listAgentEnvironment,
  saveAgentVariables,
} from "./agent-environment.js";

export interface AgentEnvironmentProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentEnvironmentProcedures(seams: AgentEnvironmentProcedureSeams) {
  const signedIn = hosted.agentEnvironment.use(accountMiddleware(seams.resolveUserId));
  const keyed = signedIn.use(keyRingMiddleware);

  return {
    list: signedIn.list.effect(function* ({ input, context }) {
      return yield* listAgentEnvironment(
        yield* keyRingIfHeld,
        context.userId,
        yield* pathUuid(input.id),
      );
    }),
    save: keyed.save.effect(function* ({ input, context: { userId, ring } }) {
      return yield* saveAgentVariables(ring, userId, yield* pathUuid(input.params.id), input.body);
    }),
    delete: signedIn.delete.effect(function* ({ input, context }) {
      return yield* deleteAgentVariable(
        yield* keyRingIfHeld,
        context.userId,
        yield* pathUuid(input.id),
        input.name,
      );
    }),
  };
}
