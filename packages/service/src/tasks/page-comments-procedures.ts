import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { DESCRIPTION_COMMENT_OUTCOME } from "@repo/database/models/comment-thread-writes";
import {
  pageCommentStamps,
  readPageCommentCounts,
  readPageCommentThreads,
} from "@repo/database/models/page-comments";
import { TOPIC } from "@repo/database/sync/notification";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENTS_CURSOR_START,
  type DescriptionCommentsAnswer,
} from "@repo/features/description-comment-wire";
import { Effect, Option } from "effect";
import { CODER } from "../agents/coder-host/bounds.js";
import { cursorOf, heldUntilMoved } from "../http/held-read.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { startPageCommentThread } from "./description-comment-writes.js";
import { memberCommentAnswer, reviewOf, withTxid } from "./description-comments-procedures.js";

export interface PageCommentsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function pageCommentsPast(
  db: MemberDatabase,
  pageId: string,
  after: string,
): Effect.Effect<Option.Option<DescriptionCommentsAnswer>, StoreFailure, DatabaseServices> {
  return heldUntilMoved(
    pageCommentStamps(db, pageId),
    after,
    [
      [TOPIC.PAGE, pageId],
      [TOPIC.ACCOUNT, db.userId],
    ],
    CODER.MESSAGES_POLL,
    CODER.MESSAGES_HOLD,
  ).pipe(
    Effect.andThen(readPageCommentThreads(db, pageId)),
    Effect.map(Option.map((threads) => ({ threads: [...threads], cursor: cursorOf(threads) }))),
  );
}

export function pageCommentsProcedures(seams: PageCommentsProcedureSeams) {
  const member = hosted.pageComments.use(accountMiddleware(seams.resolveUserId));

  return {
    read: member.read.effect(function* ({ input, context }) {
      const pageId = yield* pathUuid(input.id);

      const read = yield* hostedStoreOrUnavailable(
        pageCommentsPast(context.db, pageId, input.after ?? DESCRIPTION_COMMENTS_CURSOR_START),
      );

      if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return read.value;
    }),
    counts: member.counts.effect(function* ({ input, context }) {
      const counts = yield* hostedStoreOrUnavailable(readPageCommentCounts(context.db, input.ids));

      return { counts };
    }),
    start: member.start.effect(function* ({ input, context }) {
      const start = input.body;
      const pageId = yield* pathUuid(input.params.id);

      if (start.page.id !== pageId) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: context.userId } as const;

      const outcome = yield* hostedStoreOrUnavailable(startPageCommentThread(writer, start));

      if (outcome.status === DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN) {
        return yield* Effect.fail(HOSTED_REFUSAL.ID_TAKEN);
      }

      if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) {
        return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      }

      const body = yield* memberCommentAnswer(outcome, {
        userId: context.userId,
        words: start.words,
        clientKey: start.clientKey,
        isReply: false,
        ...reviewOf(start),
      });

      return {
        status: "thread" in body ? HOSTED_HTTP_STATUS.CREATED : HOSTED_HTTP_STATUS.OK,
        body: withTxid(body, outcome),
      };
    }),
  };
}
