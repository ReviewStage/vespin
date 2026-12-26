import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import {
  type CommentThreadHome,
  markCommentThread,
  readCommentThread,
  readCommentThreadHome,
  readCommentVersions,
} from "@repo/database/models/comment-threads";
import {
  readCommentPicture,
  readMediaCommentCounts,
  readMediaCommentThreads,
} from "@repo/database/models/media-comments";
import { hostedOperations } from "@repo/features/contract";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
} from "@repo/features/description-comment-wire";
import { Effect, Option } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { actOnCommentThread, startMediaCommentThread } from "./description-comment-writes.js";
import {
  type MentioningComment,
  memberCommentAnswer,
  outcomeAnswer,
  reviewable,
  reviewOf,
  withTxid,
} from "./description-comments-procedures.js";

export interface MediaCommentsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const homedCommentAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  outcome: DescriptionCommentOutcome,
  comment: MentioningComment,
  home: CommentThreadHome,
) {
  if (outcome.status === DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN) {
    return yield* Effect.fail(HOSTED_REFUSAL.ID_TAKEN);
  }

  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return yield* memberCommentAnswer(outcome, { ...comment, workspaceId: home.workspaceId });
});

export function mediaCommentsProcedures(seams: MediaCommentsProcedureSeams) {
  const member = hosted.mediaComments.use(accountMiddleware(seams.resolveUserId));

  return member.router({
    read: handle(hostedOperations["mediaComments.read"], function* ({ input, db }) {
      const attachmentId = yield* pathUuid(input.id);

      const read = yield* hostedStoreOrUnavailable(readMediaCommentThreads(db, attachmentId));

      if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { threads: read.value };
    }),
    counts: handle(hostedOperations["mediaComments.counts"], function* ({ input, db }) {
      const counts = yield* hostedStoreOrUnavailable(readMediaCommentCounts(db, input.ids));

      return { counts };
    }),
    start: handle(hostedOperations["mediaComments.start"], function* ({ input, db, userId }) {
      const start = input.body;
      const attachmentId = yield* pathUuid(input.params.id);

      if (start.media.id !== attachmentId)
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId } as const;

      const picture = yield* hostedStoreOrUnavailable(readCommentPicture(db, attachmentId));

      if (Option.isNone(picture)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const outcome = yield* hostedStoreOrUnavailable(startMediaCommentThread(writer, start));

      const body = yield* homedCommentAnswer(
        outcome,
        {
          userId,
          words: start.words,
          clientKey: start.clientKey,
          isReply: false,
          ...reviewOf(start),
        },
        picture.value,
      );

      return {
        status: "thread" in body ? HOSTED_HTTP_STATUS.CREATED : HOSTED_HTTP_STATUS.OK,
        body: withTxid(body, outcome),
      };
    }),
    versions: handle(hostedOperations["mediaComments.versions"], function* ({ input, db }) {
      const threadId = yield* pathUuid(input.thread);

      const versions = yield* hostedStoreOrUnavailable(
        readCommentVersions(db, threadId, input.entry),
      );

      if (Option.isNone(versions)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return {
        versions: versions.value.map(({ words, writtenAt, replacedAt }) => ({
          text: words,
          writtenAt: writtenAt.getTime(),
          replacedAt: replacedAt.getTime(),
        })),
      };
    }),
    markRead: handle(hostedOperations["mediaComments.markRead"], function* ({ input, db }) {
      const threadId = yield* pathUuid(input.params.thread);

      const marked = yield* hostedStoreOrUnavailable(
        markCommentThread(db, threadId, input.body.readMark),
      );

      if (Option.isNone(marked)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return marked.value;
    }),
    act: handle(hostedOperations["mediaComments.act"], function* ({ input, db, userId }) {
      const action = input.body;
      const threadId = yield* pathUuid(input.params.thread);
      const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId } as const;

      const home = yield* hostedStoreOrUnavailable(readCommentThreadHome(db, threadId));

      if (Option.isNone(home)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      if (
        action.action === DESCRIPTION_COMMENT_ACTION.REPLY &&
        (action.held === true || action.along !== undefined)
      ) {
        const read = yield* hostedStoreOrUnavailable(readCommentThread(db, threadId));

        if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        if (!reviewable(read.value)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const outcome = yield* hostedStoreOrUnavailable(actOnCommentThread(writer, threadId, action));

      if (action.action !== DESCRIPTION_COMMENT_ACTION.REPLY) {
        return withTxid(yield* outcomeAnswer(outcome), outcome);
      }

      const body = yield* homedCommentAnswer(
        outcome,
        {
          userId,
          words: action.words,
          clientKey: action.clientKey,
          isReply: true,
          ...reviewOf(action),
        },
        home.value,
      );

      return withTxid(body, outcome);
    }),
  });
}
