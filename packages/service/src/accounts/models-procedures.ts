import { failureKind } from "@repo/runtime/effect";
import { Effect } from "effect";
import {
  accountFastOffer,
  macOffers,
  markedUnconnected,
  teammateMacOffers,
} from "../agents/coder-host/agent-runtime-choice.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { CursorModelCatalog, withCursorModels } from "../providers/cursor-models.js";
import { readsGemini, withGeminiModels } from "../providers/gemini-models.js";
import { ModelCatalog, offeredToAccount } from "../providers/model-catalog.js";

export interface ModelsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function modelsProcedures(seams: ModelsProcedureSeams) {
  return {
    list: hosted.models.list.use(accountMiddleware(seams.resolveUserId)).effect(function* ({
      context,
    }) {
      const catalog = yield* ModelCatalog;

      const models = yield* catalog.read.pipe(
        Effect.tapError((unavailable) =>
          Effect.logWarning(
            `the model catalog could not be read: ${failureKind(unavailable.cause)}`,
          ),
        ),
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const fastOffer = yield* hostedStoreOrUnavailable(accountFastOffer(context.userId));

      const cursorModels = yield* (yield* CursorModelCatalog).forAccount(context.userId);
      const withCursor = withCursorModels(offeredToAccount(models, fastOffer), cursorModels);

      const offered = readsGemini(context.request) ? withGeminiModels(withCursor) : withCursor;

      const macs = yield* hostedStoreOrUnavailable(macOffers(context.userId));

      const teammateMacs = yield* hostedStoreOrUnavailable(teammateMacOffers(context.userId));

      return {
        models: yield* hostedStoreOrUnavailable(markedUnconnected(context.userId, offered)),
        ...(macs.length > 0 && { macs }),
        ...(teammateMacs.length > 0 && { teammateMacs }),
      };
    }),
  };
}
