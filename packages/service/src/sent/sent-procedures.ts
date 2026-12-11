import { listSentMessages } from "@repo/database/models/sent-messages";
import { SENT_LISTED_MAX } from "@repo/features/sent-wire";
import { Effect } from "effect";
import { hostedStoreOrUnavailable, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

export interface SentProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function sentProcedures(seams: SentProcedureSeams) {
  const sent = hosted.sent.use(accountMiddleware(seams.resolveUserId));

  return {
    list: sent.list.effect(function* ({ input, context }) {
      const listed = yield* hostedStoreOrUnavailable(
        listSentMessages(context.userId, input.workspaceId, SENT_LISTED_MAX),
      ).pipe(Effect.withSpan("web/listSentMessages"));

      return {
        messages: listed.map(({ sentAt, ...message }) => ({
          ...message,
          sentAt: sentAt.getTime(),
        })),
      };
    }),
  };
}
