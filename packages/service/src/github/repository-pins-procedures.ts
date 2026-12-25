import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { pinRepository, readRepositoryPins } from "./repository-pins.js";

export interface RepositoryPinsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function repositoryPinsProcedures(seams: RepositoryPinsProcedureSeams) {
  const pins = hosted.repositoryPins.use(accountMiddleware(seams.resolveUserId));

  return {
    list: pins.list.effect(function* ({ context }) {
      return yield* readRepositoryPins(context.db);
    }),
    set: pins.set.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      return yield* pinRepository(context.db, input.repository, input.pinned);
    }),
  };
}
