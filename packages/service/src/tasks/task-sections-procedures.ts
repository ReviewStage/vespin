import type { StoreFailure } from "@repo/database/core/query";
import {
  listTaskSections,
  type TaskSectionIdTaken,
  type TaskSectionTitleTaken,
  writeTaskSections,
} from "@repo/database/models/task-section-store";
import { Effect, Option, Predicate } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, writeReceiptMiddleware } from "../orpc/base.js";

export interface TaskSectionsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function sectionWriteRefused(
  failure: StoreFailure | TaskSectionIdTaken | TaskSectionTitleTaken,
): Effect.Effect<never, HostedRefusal> {
  if (Predicate.isTagged(failure, "TaskSectionIdTaken"))
    return Effect.fail(HOSTED_REFUSAL.ID_TAKEN);

  if (Predicate.isTagged(failure, "TaskSectionTitleTaken")) {
    const { id, title } = failure.section;

    return Effect.fail({ ...HOSTED_REFUSAL.ALREADY_EXISTS, existingSection: { id, title } });
  }

  return hostedStoreOrUnavailable(Effect.fail(failure));
}

export function taskSectionsProcedures(seams: TaskSectionsProcedureSeams) {
  const sections = hosted.taskSections.use(accountMiddleware(seams.resolveUserId));

  return {
    list: sections.list.effect(function* ({ context }) {
      return yield* hostedStoreOrUnavailable(listTaskSections(context.userId));
    }),
    write: sections.write.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const written = yield* writeTaskSections(context.userId, input).pipe(
        Effect.catch(sectionWriteRefused),
      );

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

      return written.value;
    }),
  };
}
