import type { StoreFailure } from "@repo/database/core/query";
import {
  listTaskSections,
  type TaskSectionIdTaken,
  writeTaskSections,
} from "@repo/database/models/task-section-store";
import { hostedOperations } from "@repo/features/contract";
import { Effect, Option, Predicate } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

export interface TaskSectionsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function sectionWriteRefused(
  failure: StoreFailure | TaskSectionIdTaken,
): Effect.Effect<never, HostedRefusal> {
  if (Predicate.isTagged(failure, "TaskSectionIdTaken"))
    return Effect.fail(HOSTED_REFUSAL.ID_TAKEN);

  return hostedStoreOrUnavailable(Effect.fail(failure));
}

export function taskSectionsProcedures(seams: TaskSectionsProcedureSeams) {
  const sections = hosted.taskSections.use(accountMiddleware(seams.resolveUserId));

  return sections.router({
    list: handle(hostedOperations["taskSections.list"], function* ({ db }) {
      return yield* hostedStoreOrUnavailable(listTaskSections(db));
    }),
    write: handle(hostedOperations["taskSections.write"], function* ({ input, db }) {
      const written = yield* writeTaskSections(db, input).pipe(Effect.catch(sectionWriteRefused));

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      return written.value;
    }).use(writeReceiptMiddleware),
  });
}
