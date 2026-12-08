import type { DatabaseServices } from "@repo/database/core/query";
import {
  removeSlackConfigToken,
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import type { SlackConfigTokenAnswer } from "@repo/features/slack-config-token-wire";
import { EXPERIMENT } from "@repo/settings";
import { DateTime, Duration, Effect, Option, Redacted } from "effect";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import { experimentOnIn } from "../agents/workspace-experiment-on.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";

const CONFIG_TOKEN_LIFETIME = Duration.hours(12);

export interface SlackConfigTokenProcedureSeams {
  resolveUserId: UserIdResolver;
}

const memberWithSlackApps = Effect.fn("web/slackConfigTokenMember")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  if (!(yield* experimentOnIn(workspace.id, EXPERIMENT.MANAGER_SLACK_APPS))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return workspace.id;
});

export function slackConfigTokenProcedures(seams: SlackConfigTokenProcedureSeams) {
  const held = hosted.slackConfigToken
    .use(accountMiddleware(seams.resolveUserId))
    .use(keyRingMiddleware);

  return {
    read: held.read.effect(function* ({ context, input }) {
      const organizationId = yield* memberWithSlackApps(context.userId, input.workspaceId);

      const token = yield* hostedStoreOrUnavailable(
        slackConfigTokenOf(context.ring, organizationId, context.userId),
      );

      return { saved: Option.isSome(token) } satisfies SlackConfigTokenAnswer;
    }),

    save: held.save.effect(function* ({ context, input }) {
      const organizationId = yield* memberWithSlackApps(context.userId, input.workspaceId);
      const now = yield* DateTime.now;

      const saved = yield* hostedStoreOrUnavailable(
        saveSlackConfigToken(context.ring, {
          organizationId,
          userId: context.userId,
          accessToken: Redacted.make(input.accessToken),
          refreshToken: Redacted.make(input.refreshToken),
          accessTokenExpiresAt: DateTime.toDateUtc(
            DateTime.addDuration(now, CONFIG_TOKEN_LIFETIME),
          ),
        }),
      );

      if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { saved } satisfies SlackConfigTokenAnswer;
    }),

    remove: held.remove.effect(function* ({ context, input }) {
      const organizationId = yield* memberWithSlackApps(context.userId, input.workspaceId);
      yield* hostedStoreOrUnavailable(removeSlackConfigToken(organizationId, context.userId));

      return { saved: false } satisfies SlackConfigTokenAnswer;
    }),
  };
}
