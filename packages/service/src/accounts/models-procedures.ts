import { accountExperimentOn } from "@repo/database/models/account-store";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import {
  accountFastOffer,
  macOffers,
  markedRunnable,
  teammateMacOffers,
} from "../agents/coder-host/agent-runtime-choice.js";
import { hostedStoreOrUnavailable, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  CursorModelCatalog,
  macsWithCursor,
  withCursorModels,
} from "../providers/cursor-models.js";
import { readsGemini } from "../providers/gemini-models.js";
import { ModelCatalog, offeredToAccount } from "../providers/model-catalog.js";

export interface ModelsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function modelsProcedures(seams: ModelsProcedureSeams) {
  return {
    list: hosted.models.list.use(accountMiddleware(seams.resolveUserId)).effect(function* ({
      context,
    }) {
      const read = yield* (yield* ModelCatalog).read;
      const gemini = readsGemini(context.request);

      const models = gemini
        ? read
        : read.filter((model) => model.provider !== MODEL_PROVIDER.GOOGLE);

      const fastOffer = yield* hostedStoreOrUnavailable(accountFastOffer(context.userId));

      const cursorOn = yield* hostedStoreOrUnavailable(
        accountExperimentOn(context.userId, EXPERIMENT.CURSOR),
      );

      const cursorModels = cursorOn
        ? yield* (yield* CursorModelCatalog).forAccount(context.userId)
        : [];

      const offered = withCursorModels(offeredToAccount(models, fastOffer), cursorOn, cursorModels);

      const macs = macsWithCursor(
        yield* hostedStoreOrUnavailable(macOffers(context.userId)),
        cursorOn,
      );

      const teammateMacs = yield* hostedStoreOrUnavailable(teammateMacOffers(context.userId));

      return {
        models: yield* hostedStoreOrUnavailable(markedRunnable(context.userId, offered)),
        ...(macs.length > 0 && { macs }),
        ...(teammateMacs.length > 0 && { teammateMacs }),
      };
    }),
  };
}
