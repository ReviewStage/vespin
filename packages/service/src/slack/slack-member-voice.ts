import { memberDb } from "@repo/database/core/scoped-db";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import {
  heldSlackMemberToken,
  lockSlackMemberAs,
  slackIdFreeFor,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { Effect, Option } from "effect";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import {
  SLACK_MEMBER_REFUSAL,
  SLACK_REACTION_ERROR,
  SlackBotFailure,
  type SlackBotService,
  type SlackFileSender,
  type SlackMemberCalls,
  SlackMemberRefusal,
  type SlackMemberVoice,
  type SlackShareUnread,
  type SlackWebApi,
} from "./slack-bot-contract.js";
import { connectedSlackIdOrSkip } from "./slack-bot-members.js";
import { contentArgs, messageWithUploaded, uploadedFiles } from "./slack-bot-messages.js";
import { SLACK_METHOD } from "./slack-web-api.js";

const SLACK_REVOKED_CODES: ReadonlySet<string> = new Set([
  "token_revoked",
  "token_expired",
  "invalid_auth",
  "not_authed",
  "account_inactive",
]);

const SLACK_REFUSED_CODES: ReadonlySet<string> = new Set([
  "not_in_channel",
  "channel_not_found",
  "is_archived",
  "missing_scope",
  "restricted_action",
  "cant_update_message",
  "message_not_found",
]);

function memberRefusalOf(cause: SlackBotFailure | SlackShareUnread): SlackMemberRefusal {
  const code = cause instanceof SlackBotFailure ? cause.code : undefined;

  if (code === undefined)
    return new SlackMemberRefusal({ reason: SLACK_MEMBER_REFUSAL.UNANSWERED });

  if (SLACK_REVOKED_CODES.has(code)) {
    return new SlackMemberRefusal({ reason: SLACK_MEMBER_REFUSAL.REVOKED, code });
  }

  return new SlackMemberRefusal({
    reason: SLACK_REFUSED_CODES.has(code)
      ? SLACK_MEMBER_REFUSAL.REFUSED
      : SLACK_MEMBER_REFUSAL.UNANSWERED,
    code,
  });
}

function slackMemberVoiceOver(
  grant: string | undefined,
  slackUserId: string,
  api: SlackWebApi,
  transfer: SlackFileSender | undefined,
): SlackMemberVoice {
  return {
    grant,
    slackUserId,
    upload: (files) => uploadedFiles(api, transfer, files),
    reply: (channel, threadTs, content, uploaded) =>
      messageWithUploaded(api, { channel, threadTs }, content, uploaded, undefined).pipe(
        Effect.mapError(memberRefusalOf),
      ),
    update: (channel, ts, content) =>
      api(SLACK_METHOD.CHAT_UPDATE, { channel, ts, ...contentArgs(content) }).pipe(
        Effect.asVoid,
        Effect.mapError(memberRefusalOf),
      ),
    react: (channel, ts, emoji, reacted) =>
      api(reacted ? SLACK_METHOD.REACTIONS_ADD : SLACK_METHOD.REACTIONS_REMOVE, {
        channel,
        timestamp: ts,
        name: emoji,
      }).pipe(
        Effect.asVoid,
        Effect.catchIf(
          (cause) =>
            cause.code ===
            (reacted ? SLACK_REACTION_ERROR.ALREADY_REACTED : SLACK_REACTION_ERROR.NO_REACTION),
          () => Effect.void,
        ),
        Effect.mapError(memberRefusalOf),
      ),
  };
}

const borrowableSignIn = Effect.fnUntraced(function* (
  borrowed: SlackWebApi,
  organizationId: string,
  userId: string,
  claim: (slackUserId: string) => TaskStoreEffect<boolean>,
) {
  const installation = yield* workspaceSlackInstallation(organizationId);

  if (Option.isNone(installation)) return Option.none<BorrowedSignIn>();
  const { teamId } = installation.value;

  for (const connection of yield* readIntegrationConnections({ organizationId, userId })) {
    if (connection.provider !== INTEGRATION_PROVIDER.SLACK) continue;

    if (connection.status !== INTEGRATION_ROW_STATUS.CONNECTED) continue;
    const { connectSubject } = connection;
    const found = yield* connectedSlackIdOrSkip(borrowed, teamId, connectSubject);

    if (Option.isNone(found)) continue;

    if (yield* claim(found.value)) {
      return Option.some<BorrowedSignIn>({ slackUserId: found.value, connectSubject });
    }
  }

  return Option.none<BorrowedSignIn>();
});

interface BorrowedSignIn {
  readonly slackUserId: string;
  readonly connectSubject: string;
}

const borrowedVoice = Effect.fnUntraced(function* (
  borrowed: SlackWebApi,
  transfer: SlackFileSender | undefined,
  organizationId: string,
  userId: string,
) {
  const signIn = yield* borrowableSignIn(borrowed, organizationId, userId, (slackUserId) =>
    lockSlackMemberAs(organizationId, userId, slackUserId),
  );

  if (Option.isNone(signIn)) return Option.none<SlackMemberVoice>();
  const { slackUserId, connectSubject } = signIn.value;
  const api: SlackWebApi = (method, args) => borrowed(method, args, connectSubject);

  return Option.some(slackMemberVoiceOver(undefined, slackUserId, api, transfer));
});

export function voiceBorrowableOf(
  borrowed: SlackWebApi | undefined,
): SlackBotService["voiceBorrowable"] {
  return (organizationId, userId) => {
    if (borrowed === undefined) return Effect.succeed(false);

    return Effect.map(
      borrowableSignIn(borrowed, organizationId, userId, (slackUserId) =>
        slackIdFreeFor(organizationId, userId, slackUserId),
      ),
      Option.isSome,
    );
  };
}

export function memberVoiceOf(
  calls: SlackMemberCalls | undefined,
  borrowed: SlackWebApi | undefined,
  transfer: SlackFileSender | undefined,
): SlackBotService["memberVoice"] {
  return (organizationId, userId) =>
    Effect.gen(function* () {
      if (calls !== undefined) {
        const held = yield* heldSlackMemberToken(
          calls.ring,
          yield* memberDb(userId),
          organizationId,
        );

        if (Option.isSome(held)) {
          const { grant, slackUserId, token } = held.value;

          return Option.some(slackMemberVoiceOver(grant, slackUserId, calls.api(token), transfer));
        }
      }

      if (borrowed === undefined) return Option.none<SlackMemberVoice>();

      return yield* borrowedVoice(borrowed, transfer, organizationId, userId);
    });
}
