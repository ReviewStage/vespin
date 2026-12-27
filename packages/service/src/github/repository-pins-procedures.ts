import { hostedOperations } from "@repo/features/contract";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { pinRepository, readRepositoryPins } from "./repository-pins.js";

export interface RepositoryPinsProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function repositoryPinsProcedures(seams: RepositoryPinsProcedureSeams) {
  const pins = hosted.repositoryPins.use(accountMiddleware(seams.resolveUserId));

  return pins.router({
    list: handle(hostedOperations["repositoryPins.list"], function* ({ db }) {
      return yield* readRepositoryPins(db);
    }),
    set: handle(hostedOperations["repositoryPins.set"], function* ({ input, db }) {
      return yield* pinRepository(db, input.repository, input.pinned);
    }).use(writeReceiptMiddleware),
  });
}
