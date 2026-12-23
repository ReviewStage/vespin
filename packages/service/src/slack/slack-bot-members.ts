import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import {
  recordSlackMemberLookup,
  slackMemberLookup,
  slackMemberOf,
  slackUnresolvedConnections,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { readAccountPerson } from "../accounts/account-person.js";
import { readIntegrationConnections } from "../integrations/integration-store.js";
import type { SlackBotFailure, SlackWebApi } from "./slack-bot-contract.js";
import { readAnswer } from "./slack-bot-reads.js";
import { SLACK_METHOD } from "./slack-web-api.js";

const SLACK_MEMBER_MISS_LIFETIME = Duration.days(1);

const SLACK_USERS_NOT_FOUND = "users_not_found";

const MemberAuthSchema = Schema.Struct({ team_id: Schema.String, user_id: Schema.String });

const LookupSchema = Schema.Struct({ user: Schema.Struct({ id: Schema.String }) });

function connectedSlackId(
  api: SlackWebApi,
  teamId: string,
  connectSubject: string,
): Effect.Effect<Option.Option<string>, SlackBotFailure> {
  return api(SLACK_METHOD.AUTH_TEST, {}, connectSubject).pipe(
    Effect.flatMap((answer) => readAnswer(SLACK_METHOD.AUTH_TEST, MemberAuthSchema)(answer)),
    Effect.map((answer) =>
      answer.team_id === teamId ? Option.some(answer.user_id) : Option.none<string>(),
    ),
  );
}

export function connectedSlackIdOrSkip(api: SlackWebApi, teamId: string, connectSubject: string) {
  return connectedSlackId(api, teamId, connectSubject).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning(
          "The Slack bot could not read a member's own Slack account, so it tries the next one",
          failure.message,
        ),
        Option.none<string>(),
      ),
    ),
  );
}

const ownSlackId = Effect.fnUntraced(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  userId: string,
) {
  const connections = yield* readIntegrationConnections({ organizationId, userId });

  for (const connection of connections) {
    if (connection.provider !== INTEGRATION_PROVIDER.SLACK) continue;

    if (connection.status !== INTEGRATION_ROW_STATUS.CONNECTED) continue;
    const found = yield* connectedSlackIdOrSkip(api, teamId, connection.connectSubject);

    if (Option.isSome(found)) return found;
  }

  return Option.none<string>();
});

const emailSlackId = Effect.fnUntraced(function* (api: SlackWebApi, userId: string) {
  const email = (yield* readAccountPerson(userId))?.email;

  if (email === undefined) return Option.none<string>();

  return yield* api(SLACK_METHOD.USERS_LOOKUP_BY_EMAIL, { email }).pipe(
    Effect.flatMap((answer) =>
      readAnswer(SLACK_METHOD.USERS_LOOKUP_BY_EMAIL, LookupSchema)(answer),
    ),
    Effect.map((answer) => Option.some(answer.user.id)),
    Effect.catchIf(
      (failure) => failure.code === SLACK_USERS_NOT_FOUND,
      () => Effect.succeed(Option.none<string>()),
    ),
  );
});

const connectedMemberSlackId = Effect.fnUntraced(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  userId: string,
) {
  const found = yield* ownSlackId(api, organizationId, teamId, userId);

  if (Option.isSome(found)) yield* recordSlackMemberLookup(organizationId, userId, found.value);

  return found;
});

export const memberSlackId = Effect.fn("web/slackMemberId")(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  userId: string,
) {
  const kept = yield* slackMemberLookup(organizationId, userId);

  if (Option.isSome(kept) && kept.value.slackUserId !== null) {
    return Option.some(kept.value.slackUserId);
  }

  const connected = yield* connectedMemberSlackId(api, organizationId, teamId, userId);

  if (Option.isSome(connected)) return connected;

  if (Option.isSome(kept)) {
    const { lookedUpAt } = kept.value;

    const askedAgainAt = DateTime.addDuration(
      DateTime.fromDateUnsafe(lookedUpAt),
      SLACK_MEMBER_MISS_LIFETIME,
    );

    if (DateTime.isLessThan(yield* DateTime.now, askedAgainAt)) return Option.none<string>();
  }

  const found = yield* emailSlackId(api, userId);
  yield* recordSlackMemberLookup(organizationId, userId, Option.getOrNull(found));

  return found;
});

export const memberOfSlackUser = Effect.fn("web/slackMemberOf")(function* (
  api: SlackWebApi,
  organizationId: string,
  teamId: string,
  slackUserId: string,
) {
  const kept = yield* slackMemberOf(organizationId, teamId, slackUserId);

  if (Option.isSome(kept)) return kept;
  const installation = yield* workspaceSlackInstallation(organizationId);

  if (Option.isNone(installation) || installation.value.teamId !== teamId) {
    return Option.none<string>();
  }

  const resolved = new Set<string>();

  for (const { userId, connectSubject } of yield* slackUnresolvedConnections(organizationId)) {
    if (resolved.has(userId)) continue;
    const found = yield* connectedSlackIdOrSkip(api, teamId, connectSubject);

    if (Option.isNone(found)) continue;
    resolved.add(userId);
    yield* recordSlackMemberLookup(organizationId, userId, found.value);

    if (found.value === slackUserId) return Option.some(userId);
  }

  return Option.none<string>();
});
