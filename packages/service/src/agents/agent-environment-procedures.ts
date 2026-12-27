import { hostedOperations } from "@repo/features/contract";
import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, hostedKeyRing, keyRingIfHeld } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  deleteAgentVariable,
  listAgentEnvironment,
  saveAgentVariables,
} from "./agent-environment.js";

export interface AgentEnvironmentProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentEnvironmentProcedures(seams: AgentEnvironmentProcedureSeams) {
  const resource = hosted.agentEnvironment.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["agentEnvironment.list"], function* ({ input, db }) {
      return yield* listAgentEnvironment(yield* keyRingIfHeld, db, yield* pathUuid(input.id));
    }),
    save: handle(hostedOperations["agentEnvironment.save"], function* ({ input, db }) {
      const ring = yield* hostedKeyRing;

      return yield* saveAgentVariables(ring, db, yield* pathUuid(input.params.id), input.body);
    }),
    delete: handle(hostedOperations["agentEnvironment.delete"], function* ({ input, db }) {
      return yield* deleteAgentVariable(
        yield* keyRingIfHeld,
        db,
        yield* pathUuid(input.id),
        input.name,
      );
    }),
  });
}
