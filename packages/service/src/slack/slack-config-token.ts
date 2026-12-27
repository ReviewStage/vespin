import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  lockSlackConfigToken,
  type SlackConfigToken,
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import { Data, DateTime, Duration, Effect, Option, Redacted, Schema } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import {
  SLACK_CALL_AUTH,
  SLACK_CALL_DEADLINE,
  SLACK_CALL_OUTCOME,
  SLACK_METHOD,
  slackCallReading,
} from "./slack-web-api.js";

const ROTATE_AHEAD = Duration.minutes(5);

const SLACK_RATE_LIMITED = "ratelimited";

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
  return slackCallReading(
    SLACK_METHOD.TOOLING_TOKENS_ROTATE,
    { refresh_token: Redacted.value(refreshToken) },
    SLACK_CALL_AUTH.none(),
    RotatedSchema,
    SLACK_CALL_DEADLINE,
  ).pipe(
    Effect.mapError(({ outcome, code }) =>
      unusable(
        outcome === SLACK_CALL_OUTCOME.REFUSED && code !== SLACK_RATE_LIMITED
          ? SLACK_CONFIG_TOKEN_UNUSABLE.REFUSED
          : SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED,
      )(),
    ),
  );
}

function isFresh(token: SlackConfigToken, now: DateTime.Utc): boolean {
  return DateTime.isGreaterThan(
    DateTime.makeUnsafe(token.accessTokenExpiresAt),
    DateTime.addDuration(now, ROTATE_AHEAD),
  );
}

const readToken = Effect.fn("web/slackConfigTokenRead")(function* (
  ring: KeyRing,
  db: MemberDatabase,
  workspaceId: string,
) {
  const token = yield* slackConfigTokenOf(ring, db, workspaceId);

  if (Option.isNone(token))
    return yield* Effect.fail(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.MISSING)());

  return token.value;
});

const rotateLocked = Effect.fn("web/slackConfigTokenRotate")(function* (
  ring: KeyRing,
  db: MemberDatabase,
  workspaceId: string,
) {
  if (!(yield* lockSlackConfigToken(db, workspaceId))) {
    return yield* Effect.fail(unusable(SLACK_CONFIG_TOKEN_UNUSABLE.MISSING)());
  }

  const token = yield* readToken(ring, db, workspaceId);

  if (isFresh(token, yield* DateTime.now)) return token.accessToken;
  const rotated = yield* rotateToken(token.refreshToken);
  const accessToken = Redacted.make(rotated.token);

  const saved = yield* saveSlackConfigToken(ring, db, {
    workspaceId,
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
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<
  Redacted.Redacted<string>,
  SlackConfigTokenUnusable | StoreFailure,
  DatabaseServices | HttpClient.HttpClient
> {
  const token = yield* readToken(ring, db, workspaceId);

  if (isFresh(token, yield* DateTime.now)) return token.accessToken;
  const client = yield* SqlClient.SqlClient;

  return yield* client.withTransaction(rotateLocked(ring, db, workspaceId));
});
