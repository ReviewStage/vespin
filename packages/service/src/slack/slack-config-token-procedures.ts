import {
  removeSlackConfigToken,
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import { hostedOperations } from "@repo/features/contract";
import type { SlackConfigTokenAnswer } from "@repo/features/slack-config-token-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { DateTime, Effect, Option, Redacted } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, hostedKeyRing } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

export interface SlackConfigTokenProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function slackConfigTokenProcedures(seams: SlackConfigTokenProcedureSeams) {
  const resource = hosted.slackConfigToken.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    read: handle(hostedOperations["slackConfigToken.read"], function* ({ input, db }) {
      const ring = yield* hostedKeyRing;
      const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);

      const token = yield* hostedStoreOrUnavailable(slackConfigTokenOf(ring, db, workspace.id));

      return { saved: Option.isSome(token) } satisfies SlackConfigTokenAnswer;
    }),

    save: handle(hostedOperations["slackConfigToken.save"], function* ({ input, db }) {
      const ring = yield* hostedKeyRing;
      const now = yield* DateTime.now;

      const saved = yield* hostedStoreOrUnavailable(
        saveSlackConfigToken(ring, db, {
          workspaceId: input.workspaceId,
          accessToken: Redacted.make(input.accessToken),
          refreshToken: Redacted.make(input.refreshToken),
          accessTokenExpiresAt: DateTime.toDateUtc(now),
        }),
      );

      if (!saved) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { saved } satisfies SlackConfigTokenAnswer;
    }),

    remove: handle(hostedOperations["slackConfigToken.remove"], function* ({ input, db }) {
      yield* hostedKeyRing;
      const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);
      yield* hostedStoreOrUnavailable(removeSlackConfigToken(db, workspace.id));

      return { saved: false } satisfies SlackConfigTokenAnswer;
    }),
  });
}
