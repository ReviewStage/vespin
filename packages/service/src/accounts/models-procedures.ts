import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import { presentedClient } from "@repo/features/client-identity";
import { Effect } from "effect";
import {
  accountFastOffer,
  macOffers,
  markedRunnable,
  teammateMacOffers,
} from "../agents/coder-host/agent-runtime-choice.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { CursorModelCatalog, withCursorModels } from "../providers/cursor-models.js";
import { ModelCatalog, offeredForClient, offeredToAccount } from "../providers/model-catalog.js";

export interface ModelsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function modelsProcedures(seams: ModelsProcedureSeams) {
  return {
    list: hosted.models.list.use(accountMiddleware(seams.resolveUserId)).effect(function* ({
      context,
    }) {
      const read = yield* (yield* ModelCatalog).read;
      const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(context.userId));

      if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const fastOffer = yield* hostedStoreOrUnavailable(accountFastOffer(context.userId, home));

      const cursorModels = yield* (yield* CursorModelCatalog).forAccount(context.userId, home);

      const offered = offeredForClient(
        withCursorModels(offeredToAccount(read, fastOffer), cursorModels),
        presentedClient(context.request.headers)?.apiVersion,
      );

      const macs = yield* hostedStoreOrUnavailable(macOffers(context.userId));

      const teammateMacs = yield* hostedStoreOrUnavailable(teammateMacOffers(context.userId));

      return {
        models: yield* hostedStoreOrUnavailable(markedRunnable(context.userId, home, offered)),
        ...(macs.length > 0 && { macs }),
        ...(teammateMacs.length > 0 && { teammateMacs }),
      };
    }),
  };
}
