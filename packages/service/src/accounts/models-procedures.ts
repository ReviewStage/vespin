import { presentedClient } from "@repo/features/client-identity";
import {
  accountOffer,
  macOffers,
  markedRunnable,
  teammateMacOffers,
} from "../agents/coder-host/agent-runtime-choice.js";
import { hostedStoreOrUnavailable, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { CursorModelCatalog, withCursorModels } from "../providers/cursor-models.js";
import { ModelCatalog, offeredForClient, offeredToAccount } from "../providers/model-catalog.js";
import { keysWorkspaceOf } from "./provider-keys-procedures.js";

export interface ModelsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function modelsProcedures(seams: ModelsProcedureSeams) {
  return {
    list: hosted.models.list.use(accountMiddleware(seams.resolveUserId)).effect(function* ({
      context,
      input,
    }) {
      const read = yield* (yield* ModelCatalog).read;
      const workspaceId = yield* keysWorkspaceOf(context.userId, input?.workspaceId);

      const accountOffered = yield* hostedStoreOrUnavailable(
        accountOffer(context.userId, workspaceId),
      );

      const cursorModels = yield* (yield* CursorModelCatalog).forAccount(
        context.userId,
        workspaceId,
      );

      const offered = offeredForClient(
        withCursorModels(offeredToAccount(read, accountOffered), cursorModels),
        presentedClient(context.request.headers)?.apiVersion,
      );

      const macs = yield* hostedStoreOrUnavailable(macOffers(context.userId));

      const teammateMacs = yield* hostedStoreOrUnavailable(teammateMacOffers(context.userId));

      return {
        models: yield* hostedStoreOrUnavailable(
          markedRunnable(context.userId, workspaceId, offered),
        ),
        ...(macs.length > 0 && { macs }),
        ...(teammateMacs.length > 0 && { teammateMacs }),
      };
    }),
  };
}
