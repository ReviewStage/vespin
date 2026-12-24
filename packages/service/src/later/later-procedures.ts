import { hostedOperations } from "@repo/features/contract";
import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { changeLater, laterRows, putLater, removeLater } from "./later-writes.js";

export interface LaterProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function laterProcedures(seams: LaterProcedureSeams) {
  const later = hosted.later.use(accountMiddleware(seams.resolveUserId));

  return later.router({
    list: handle(hostedOperations["later.list"], function* ({ userId }) {
      return { items: yield* laterRows(userId) };
    }),
    put: handle(hostedOperations["later.put"], function* ({ input, userId }) {
      return yield* putLater(userId, input.subject, input.remindAt);
    }).use(writeReceiptMiddleware),
    change: handle(hostedOperations["later.change"], function* ({ input, userId }) {
      const id = yield* pathUuid(input.params.id);

      return yield* changeLater(userId, id, input.body);
    }).use(writeReceiptMiddleware),
    remove: handle(hostedOperations["later.remove"], function* ({ input, userId }) {
      const id = yield* pathUuid(input.id);

      return yield* removeLater(userId, id);
    }).use(writeReceiptMiddleware),
  });
}
