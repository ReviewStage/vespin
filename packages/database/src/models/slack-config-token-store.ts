import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option, type Redacted, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { member } from "../schemas/auth.js";
import { slackConfigToken } from "../schemas/slack-config-token.js";
import { slackInstallation } from "../schemas/slack-installation.js";
import {
  type KeyRing,
  openSlackConfigToken,
  SLACK_CONFIG_TOKEN,
  type SlackConfigTokenOwner,
  sealSlackConfigToken,
} from "./provider-key-seal.js";
import type { TaskStoreEffect } from "./task-store.js";

export interface SlackConfigTokenToSave {
  readonly workspaceId: string;
  readonly accessToken: Redacted.Redacted<string>;
  readonly refreshToken: Redacted.Redacted<string>;
  readonly accessTokenExpiresAt: Date;
}

export interface SlackConfigToken extends SlackConfigTokenOwner {
  readonly accessToken: Redacted.Redacted<string>;
  readonly refreshToken: Redacted.Redacted<string>;
  readonly accessTokenExpiresAt: Date;
}

const MemberRequestSchema = Schema.Struct({
  organizationId: Schema.String,
  userId: Schema.String,
});

const findMemberTeam = SqlSchema.findOneOption({
  Request: MemberRequestSchema,
  Result: Schema.Struct({ teamId: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ teamId: slackInstallation.teamId })
        .from(slackInstallation)
        .innerJoin(
          member,
          and(
            eq(member.organizationId, slackInstallation.organizationId),
            eq(member.userId, userId),
          ),
        )
        .where(eq(slackInstallation.organizationId, organizationId)),
    ),
});

const upsertToken = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    userId: Schema.String,
    teamId: Schema.String,
    sealedAccessToken: Schema.String,
    sealedRefreshToken: Schema.String,
    accessTokenExpiresAt: Schema.Date,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(slackConfigToken)
        .select(
          db
            .select({
              organizationId: slackInstallation.organizationId,
              userId: sql<string>`${row.userId}`.as("user_id"),
              teamId: slackInstallation.teamId,
              sealedAccessToken: sql<string>`${row.sealedAccessToken}`.as("sealed_access_token"),
              sealedRefreshToken: sql<string>`${row.sealedRefreshToken}`.as("sealed_refresh_token"),
              accessTokenExpiresAt:
                sql<Date>`${row.accessTokenExpiresAt.toISOString()}::timestamptz`.as(
                  "access_token_expires_at",
                ),
              createdAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("created_at"),
              updatedAt: sql<Date>`${row.now.toISOString()}::timestamptz`.as("updated_at"),
            })
            .from(slackInstallation)
            .where(
              and(
                eq(slackInstallation.organizationId, row.organizationId),
                eq(slackInstallation.teamId, row.teamId),
              ),
            ),
        )
        .onConflictDoUpdate({
          target: [slackConfigToken.organizationId, slackConfigToken.userId],
          set: {
            teamId: sql`excluded.team_id`,
            sealedAccessToken: sql`excluded.sealed_access_token`,
            sealedRefreshToken: sql`excluded.sealed_refresh_token`,
            accessTokenExpiresAt: sql`excluded.access_token_expires_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning({ userId: slackConfigToken.userId }),
    ),
});

const findToken = SqlSchema.findOneOption({
  Request: MemberRequestSchema,
  Result: Schema.Struct({
    teamId: Schema.String,
    sealedAccessToken: Schema.String,
    sealedRefreshToken: Schema.String,
    accessTokenExpiresAt: Schema.Date,
  }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({
          teamId: slackConfigToken.teamId,
          sealedAccessToken: slackConfigToken.sealedAccessToken,
          sealedRefreshToken: slackConfigToken.sealedRefreshToken,
          accessTokenExpiresAt: slackConfigToken.accessTokenExpiresAt,
        })
        .from(slackConfigToken)
        .where(
          and(
            eq(slackConfigToken.organizationId, organizationId),
            eq(slackConfigToken.userId, userId),
          ),
        ),
    ),
});

const lockToken = SqlSchema.findAll({
  Request: MemberRequestSchema,
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .select({ userId: slackConfigToken.userId })
        .from(slackConfigToken)
        .where(
          and(
            eq(slackConfigToken.organizationId, organizationId),
            eq(slackConfigToken.userId, userId),
          ),
        )
        .for("update"),
    ),
});

const deleteToken = SqlSchema.findAll({
  Request: MemberRequestSchema,
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, userId }) =>
    Database.use((db) =>
      db
        .delete(slackConfigToken)
        .where(
          and(
            eq(slackConfigToken.organizationId, organizationId),
            eq(slackConfigToken.userId, userId),
          ),
        )
        .returning({ userId: slackConfigToken.userId }),
    ),
});

export function saveSlackConfigToken(
  ring: KeyRing,
  db: MemberDatabase,
  token: SlackConfigTokenToSave,
): TaskStoreEffect<boolean> {
  const slackMember = { organizationId: token.workspaceId, userId: db.userId };

  return Effect.gen(function* () {
    const team = yield* findMemberTeam(slackMember);

    if (Option.isNone(team)) return false;

    const now = yield* DateTime.nowAsDate;

    const owner = { ...slackMember, teamId: team.value.teamId };

    const written = yield* upsertToken({
      ...owner,
      sealedAccessToken: sealSlackConfigToken(
        ring,
        owner,
        SLACK_CONFIG_TOKEN.ACCESS,
        token.accessToken,
      ),
      sealedRefreshToken: sealSlackConfigToken(
        ring,
        owner,
        SLACK_CONFIG_TOKEN.REFRESH,
        token.refreshToken,
      ),
      accessTokenExpiresAt: token.accessTokenExpiresAt,
      now,
    });

    return written.length > 0;
  });
}

export function slackConfigTokenOf(
  ring: KeyRing,
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<Option.Option<SlackConfigToken>> {
  const slackMember = { organizationId: workspaceId, userId: db.userId };

  return Effect.gen(function* () {
    const found = yield* findToken(slackMember);

    if (Option.isNone(found)) return Option.none();

    const row = found.value;
    const owner = { ...slackMember, teamId: row.teamId };

    const accessToken = openSlackConfigToken(
      ring,
      owner,
      SLACK_CONFIG_TOKEN.ACCESS,
      row.sealedAccessToken,
    );

    const refreshToken = openSlackConfigToken(
      ring,
      owner,
      SLACK_CONFIG_TOKEN.REFRESH,
      row.sealedRefreshToken,
    );

    if (Result.isFailure(accessToken) || Result.isFailure(refreshToken)) {
      yield* Effect.logWarning(`The Slack config token of member ${db.userId} cannot be opened.`);

      return Option.none();
    }

    return Option.some({
      ...owner,
      accessToken: accessToken.success,
      refreshToken: refreshToken.success,
      accessTokenExpiresAt: row.accessTokenExpiresAt,
    });
  });
}

export function lockSlackConfigToken(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    lockToken({ organizationId: workspaceId, userId: db.userId }),
    (locked) => locked.length > 0,
  );
}

export function removeSlackConfigToken(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    deleteToken({ organizationId: workspaceId, userId: db.userId }),
    (deleted) => deleted.length > 0,
  );
}
