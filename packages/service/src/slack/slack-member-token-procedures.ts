import { INSTALL_INTENT_PROVIDER } from "@repo/database/integration-vocabulary";
import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import {
  heldSlackMemberToken,
  removeSlackMemberToken,
  slackMemberTokenSaved,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import type { SlackMemberTokenAnswer } from "@repo/features/slack-member-token-wire";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";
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
  const held = hosted.slackMemberToken.use(accountMiddleware(seams.resolveUserId));

  return {
    read: held.read.effect(function* ({ context, input }) {
      const { id: organizationId } = yield* answeredWorkspace(context.userId, input.workspaceId);

      const saved = yield* hostedStoreOrUnavailable(
        slackMemberTokenSaved(organizationId, context.userId),
      );

      if (saved) return { connected: true } satisfies SlackMemberTokenAnswer;
      const slack = yield* Effect.serviceOption(SlackBot);

      if (Option.isNone(slack)) return { connected: false } satisfies SlackMemberTokenAnswer;

      const borrowed = yield* hostedStoreOrUnavailable(
        slack.value.memberVoice(organizationId, context.userId),
      );

      return (
        Option.isSome(borrowed) ? { connected: true, throughAgents: true } : { connected: false }
      ) satisfies SlackMemberTokenAnswer;
    }),

    connect: held.connect.effect(function* ({ context, input }) {
      const workspace = yield* answeredWorkspace(context.userId, input.workspaceId);

      const installation = yield* hostedStoreOrUnavailable(
        workspaceSlackInstallation(workspace.id),
      );

      if (Option.isNone(installation)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      const settings = yield* (yield* SlackApp).settings.pipe(
        Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
      );

      const state = yield* hostedStoreOrUnavailable(
        openIntegrationInstallIntent(
          INSTALL_INTENT_PROVIDER.SLACK_MEMBER,
          context.userId,
          workspace.id,
        ),
      );

      const { origin } = new URL(context.request.url);

      return {
        url: slackMemberAuthorizeUrl(
          settings.clientId,
          SLACK_MEMBER_SCOPES,
          installation.value.teamId,
          state,
          slackInstallCallback(origin),
        ),
      };
    }),

    disconnect: held.disconnect.use(keyRingMiddleware).effect(function* ({ context, input }) {
      const { id: organizationId } = yield* answeredWorkspace(context.userId, input.workspaceId);

      const sql = yield* SqlClient.SqlClient;

      const detached = Effect.gen(function* () {
        const held = yield* heldSlackMemberToken(context.ring, organizationId, context.userId);

        if (Option.isSome(held)) {
          yield* removeSlackMemberToken(organizationId, context.userId, held.value.grant);
        }

        return held;
      });

      const token = yield* hostedStoreOrUnavailable(sql.withTransaction(detached));

      if (Option.isSome(token)) yield* revokeSlackToken(token.value.token);

      return { connected: false } satisfies SlackMemberTokenAnswer;
    }),
  };
}
