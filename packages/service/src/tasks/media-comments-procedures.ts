import {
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
import { DESCRIPTION_COMMENT_ACTOR } from "@repo/features/description-comment-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { actOnCommentThread, startMediaCommentThread } from "./description-comment-writes.js";
import { actedAnswer, actionWrite, startedAnswer } from "./description-comments-procedures.js";

export interface MediaCommentsProcedureSeams {
  resolveUserId: UserIdResolver;
}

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

      return yield* startedAnswer(outcome, start, {
        userId,
        workspaceId: picture.value.workspaceId,
      });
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
      const write = yield* actionWrite(action);

      return yield* actedAnswer(
        action,
        { userId, workspaceId: home.value.workspaceId },
        hostedStoreOrUnavailable(readCommentThread(db, threadId)),
        hostedStoreOrUnavailable(actOnCommentThread(writer, threadId, write)),
      );
    }),
  });
}
