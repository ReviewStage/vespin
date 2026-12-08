import {
  removeSlackConfigToken,
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import type { SlackConfigTokenAnswer } from "@repo/features/slack-config-token-wire";
import { DateTime, Effect, Option, Redacted } from "effect";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";

export interface SlackConfigTokenProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function slackConfigTokenProcedures(seams: SlackConfigTokenProcedureSeams) {
  const held = hosted.slackConfigToken
    .use(accountMiddleware(seams.resolveUserId))
    .use(keyRingMiddleware);

  return {
    read: held.read.effect(function* ({ context, input }) {
      const { id: organizationId } = yield* answeredWorkspace(context.userId, input.workspaceId);

      const token = yield* hostedStoreOrUnavailable(
        slackConfigTokenOf(context.ring, organizationId, context.userId),
      );

      return { saved: Option.isSome(token) } satisfies SlackConfigTokenAnswer;
    }),

    save: held.save.effect(function* ({ context, input }) {
      const { id: organizationId } = yield* answeredWorkspace(context.userId, input.workspaceId);
      const now = yield* DateTime.now;

      const saved = yield* hostedStoreOrUnavailable(
        saveSlackConfigToken(context.ring, {
          organizationId,
          userId: context.userId,
          accessToken: Redacted.make(input.accessToken),
          refreshToken: Redacted.make(input.refreshToken),
          accessTokenExpiresAt: DateTime.toDateUtc(now),
        }),
      );

      if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { saved } satisfies SlackConfigTokenAnswer;
    }),

    remove: held.remove.effect(function* ({ context, input }) {
      const { id: organizationId } = yield* answeredWorkspace(context.userId, input.workspaceId);
      yield* hostedStoreOrUnavailable(removeSlackConfigToken(organizationId, context.userId));

      return { saved: false } satisfies SlackConfigTokenAnswer;
    }),
  };
}
