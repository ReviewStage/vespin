import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  heldSlackMemberToken,
  removeSlackMemberToken,
  slackMemberTokenSaved,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { hostedOperations } from "@repo/features/contract";
import type { SlackMemberTokenAnswer } from "@repo/features/slack-member-token-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { workspaceAs } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, hostedKeyRing } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { SLACK_MEMBER_SCOPES, SlackApp } from "./slack-app.js";
import { SlackBot } from "./slack-bot.js";
import {
  revokeSlackToken,
  slackInstallCallback,
  slackMemberAuthorizeUrl,
} from "./slack-install-app.js";

export interface SlackMemberTokenProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function slackMemberTokenProcedures(seams: SlackMemberTokenProcedureSeams) {
  const resource = hosted.slackMemberToken.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    read: handle(hostedOperations["slackMemberToken.read"], function* ({ input, db, userId }) {
      const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);
      const { id: organizationId } = workspace;

      const saved = yield* hostedStoreOrUnavailable(slackMemberTokenSaved(organizationId, userId));

      if (saved) return { connected: true } satisfies SlackMemberTokenAnswer;
      const slack = yield* Effect.serviceOption(SlackBot);

      if (Option.isNone(slack)) return { connected: false } satisfies SlackMemberTokenAnswer;

      const borrowable = yield* hostedStoreOrUnavailable(
        slack.value.voiceBorrowable(organizationId, userId),
      );

      return (
        borrowable ? { connected: true, throughAgents: true } : { connected: false }
      ) satisfies SlackMemberTokenAnswer;
    }),

    connect: handle(
      hostedOperations["slackMemberToken.connect"],
      function* ({ input, db, userId, request }) {
        const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);

        const installation = yield* hostedStoreOrUnavailable(
          workspaceSlackInstallation(workspace.id),
        );

        if (Option.isNone(installation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        const settings = yield* (yield* SlackApp).settings.pipe(
          Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
        );

        const state = yield* hostedStoreOrUnavailable(
          openIntegrationInstallIntent(INSTALL_INTENT_PROVIDER.SLACK_MEMBER, userId, workspace.id),
        );

        const { origin } = new URL(request.url);

        return {
          url: slackMemberAuthorizeUrl(
            settings.clientId,
            SLACK_MEMBER_SCOPES,
            installation.value.teamId,
            state,
            slackInstallCallback(origin),
          ),
        };
      },
    ),

    disconnect: handle(
      hostedOperations["slackMemberToken.disconnect"],
      function* ({ input, db, userId }) {
        const ring = yield* hostedKeyRing;
        const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);
        const { id: organizationId } = workspace;

        const sql = yield* SqlClient.SqlClient;

        const detached = Effect.gen(function* () {
          const held = yield* heldSlackMemberToken(ring, organizationId, userId);

          if (Option.isSome(held)) {
            yield* removeSlackMemberToken(organizationId, userId, held.value.grant);
          }

          return held;
        });

        const token = yield* hostedStoreOrUnavailable(sql.withTransaction(detached));

        if (Option.isSome(token)) yield* revokeSlackToken(token.value.token);

        return { connected: false } satisfies SlackMemberTokenAnswer;
      },
    ),
  });
}
