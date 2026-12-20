import { viewAgent } from "@repo/database/models/agent-viewers";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

export interface AgentViewersProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentViewersProcedures(seams: AgentViewersProcedureSeams) {
  const viewers = hosted.agentViewers.use(accountMiddleware(seams.resolveUserId));

  return {
    view: viewers.view.effect(function* ({ input, context }) {
      const agentId = yield* pathUuid(input.id);
      const viewed = yield* hostedStoreOrUnavailable(viewAgent(context.userId, agentId));

      if (Option.isNone(viewed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { agentId, viewers: viewed.value };
    }),
  };
}
