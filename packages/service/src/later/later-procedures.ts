import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { changeLater, laterRows, putLater, removeLater } from "./later-writes.js";

export interface LaterProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function laterProcedures(seams: LaterProcedureSeams) {
  const later = hosted.later.use(accountMiddleware(seams.resolveUserId));

  return {
    list: later.list.effect(function* ({ context }) {
      return { items: yield* laterRows(context.userId) };
    }),
    put: later.put.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      return yield* putLater(context.userId, input.subject, input.remindAt);
    }),
    change: later.change.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const id = yield* pathUuid(input.params.id);

      return yield* changeLater(context.userId, id, input.body);
    }),
    remove: later.remove.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const id = yield* pathUuid(input.id);

      return yield* removeLater(context.userId, id);
    }),
  };
}
