import { viewAgent } from "@repo/database/models/agent-viewers";
import { hostedOperations } from "@repo/features/contract";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

export interface AgentViewersProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentViewersProcedures(seams: AgentViewersProcedureSeams) {
  const resource = hosted.agentViewers.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    view: handle(hostedOperations["agentViewers.view"], function* ({ input, db }) {
      const agentId = yield* pathUuid(input.id);
      const viewed = yield* hostedStoreOrUnavailable(viewAgent(db, agentId));

      if (Option.isNone(viewed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { agentId, viewers: viewed.value };
    }),
  });
}
