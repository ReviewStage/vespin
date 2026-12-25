import { hostedOperations } from "@repo/features/contract";
import {
  accountFastOffer,
  macOffers,
  markedRunnable,
  teammateMacOffers,
} from "../agents/coder-host/agent-runtime-choice.js";
import { hostedStoreOrUnavailable, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { CursorModelCatalog, withCursorModels } from "../providers/cursor-models.js";
import { ModelCatalog, offeredToAccount } from "../providers/model-catalog.js";
import { keysWorkspaceOf } from "./provider-keys-procedures.js";

export interface ModelsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function modelsProcedures(seams: ModelsProcedureSeams) {
  const signedIn = hosted.models.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    list: handle(hostedOperations["models.list"], function* ({ input, userId }) {
      const read = yield* (yield* ModelCatalog).read;
      const workspaceId = yield* keysWorkspaceOf(userId, input?.workspaceId);

      const fastOffer = yield* hostedStoreOrUnavailable(accountFastOffer(userId, workspaceId));

      const cursorModels = yield* (yield* CursorModelCatalog).forAccount(userId, workspaceId);

      const offered = withCursorModels(offeredToAccount(read, fastOffer), cursorModels);

      const macs = yield* hostedStoreOrUnavailable(macOffers(userId));

      const teammateMacs = yield* hostedStoreOrUnavailable(teammateMacOffers(userId));

      return {
        models: yield* hostedStoreOrUnavailable(markedRunnable(userId, workspaceId, offered)),
        ...(macs.length > 0 && { macs }),
        ...(teammateMacs.length > 0 && { teammateMacs }),
      };
    }),
  });
}
