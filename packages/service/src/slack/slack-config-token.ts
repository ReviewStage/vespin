import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  lockSlackConfigToken,
  type SlackConfigToken,
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import { Data, DateTime, Duration, Effect, Option, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { SqlClient } from "effect/sql";

const SLACK_ROTATE_URL = "https://slack.com/api/tooling.tokens.rotate";

const ROTATE_AHEAD = Duration.minutes(5);

const ROTATE_DEADLINE = Duration.seconds(10);

const SLACK_RATE_LIMITED = "ratelimited";

const AnswerSchema = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.optionalKey(Schema.String),
});

const RotatedSchema = Schema.Struct({
  token: Schema.String,
  refresh_token: Schema.String,
  exp: Schema.Number,
});

export const SLACK_CONFIG_TOKEN_UNUSABLE = {
  MISSING: "missing",
  REFUSED: "refused",
  UNANSWERED: "unanswered",
} as const;

type SlackConfigTokenUnusableReason =
  (typeof SLACK_CONFIG_TOKEN_UNUSABLE)[keyof typeof SLACK_CONFIG_TOKEN_UNUSABLE];

/** @public */
export class SlackConfigTokenUnusable extends Data.TaggedError("SlackConfigTokenUnusable")<{
  readonly reason: SlackConfigTokenUnusableReason;
}> {
  override get message(): string {
    return `The member's Slack config token is unusable: ${this.reason}`;
  }
}

type Rotated = typeof RotatedSchema.Type;

function unusable(reason: SlackConfigTokenUnusableReason) {
  return () => new SlackConfigTokenUnusable({ reason });
}

function rotateToken(
  refreshToken: Redacted.Redacted<string>,
): Effect.Effect<Rotated, SlackConfigTokenUnusable, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(SLACK_ROTATE_URL).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bodyUrlParams({ refresh_token: Redacted.value(refreshToken) }),
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const body = yield* client
      .execute(request)
      .pipe(
        Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)),
        Effect.scoped,
        Effect.timeout(ROTATE_DEADLINE),
        Effect.mapError(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED)),
      );

    const said = yield* Schema.decodeUnknownEffect(AnswerSchema)(body).pipe(
      Effect.mapError(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED)),
    );

    if (!said.ok) {
      return yield* Effect.fail(
        unusable(
          said.error === SLACK_RATE_LIMITED
            ? SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED
            : SLACK_CONFIG_TOKEN_UNUSABLE.REFUSED,
        )(),
      );
    }

    return yield* Schema.decodeUnknownEffect(RotatedSchema)(body).pipe(
      Effect.mapError(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED)),
    );
  });
}

function isFresh(token: SlackConfigToken, now: DateTime.Utc): boolean {
  return DateTime.isGreaterThan(
    DateTime.makeUnsafe(token.accessTokenExpiresAt),
    DateTime.addDuration(now, ROTATE_AHEAD),
  );
}

const readToken = Effect.fn("web/slackConfigTokenRead")(function* (
  ring: KeyRing,
  organizationId: string,
  userId: string,
) {
  const token = yield* slackConfigTokenOf(ring, organizationId, userId);

  if (Option.isNone(token))
    return yield* Effect.fail(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.MISSING)());

  return token.value;
});

const rotateLocked = Effect.fn("web/slackConfigTokenRotate")(function* (
  ring: KeyRing,
  organizationId: string,
  userId: string,
) {
  if (!(yield* lockSlackConfigToken(organizationId, userId))) {
    return yield* Effect.fail(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.MISSING)());
  }

  const token = yield* readToken(ring, organizationId, userId);

  if (isFresh(token, yield* DateTime.now)) return token.accessToken;
  const rotated = yield* rotateToken(token.refreshToken);
  const accessToken = Redacted.make(rotated.token);

  const saved = yield* saveSlackConfigToken(ring, {
    organizationId,
    userId,
    accessToken,
    refreshToken: Redacted.make(rotated.refresh_token),
    accessTokenExpiresAt: new Date(rotated.exp * 1000),
  });

  if (!saved) return yield* Effect.fail(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.MISSING)());

  return accessToken;
});

/** @public */
export const usableConfigToken = Effect.fn("web/usableConfigToken")(function* (
  ring: KeyRing,
  organizationId: string,
  userId: string,
): Effect.fn.Return<
  Redacted.Redacted<string>,
  SlackConfigTokenUnusable | StoreFailure,
  DatabaseServices | HttpClient.HttpClient
> {
  const token = yield* readToken(ring, organizationId, userId);

  if (isFresh(token, yield* DateTime.now)) return token.accessToken;
  const client = yield* SqlClient.SqlClient;

  return yield* client.withTransaction(rotateLocked(ring, organizationId, userId));
});
