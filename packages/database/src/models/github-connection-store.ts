import {
  GITHUB_CONNECT_CLAIM,
  type GitHubConnectClaim,
  type GitHubConnection,
} from "@repo/features/github-connection-wire";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { and, desc, eq } from "drizzle-orm";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { OAUTH_INTENT_FLOW } from "../oauth-intent-vocabulary.js";
import { account } from "../schemas/auth.js";
import { InstantColumnSchema } from "./columns.js";
import { openStateIntent, readStateIntent } from "./oauth-intent-store.js";
import type { TaskStoreEffect } from "./task-store.js";

const GITHUB_CONNECT_INTENT_LIFETIME = Duration.minutes(10);

const GitHubAccountTokensSchema = Schema.Struct({
  accessToken: Schema.NullOr(Schema.String),
  refreshToken: Schema.NullOr(Schema.String),
  accessTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
  refreshTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
});

type GitHubAccountTokens = typeof GitHubAccountTokensSchema.Type;

const findNewestGitHubAccount = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: GitHubAccountTokensSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          accessToken: account.accessToken,
          refreshToken: account.refreshToken,
          accessTokenExpiresAt: account.accessTokenExpiresAt,
          refreshTokenExpiresAt: account.refreshTokenExpiresAt,
        })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, SOCIAL_PROVIDER.GITHUB)))
        .orderBy(desc(account.updatedAt))
        .limit(1),
    ),
});

function usableAt(row: GitHubAccountTokens, now: Date): boolean {
  if (row.accessToken === null || row.refreshToken === null) return false;

  if (row.accessTokenExpiresAt === null) return false;

  if (row.accessTokenExpiresAt > now) return true;

  return row.refreshTokenExpiresAt === null || row.refreshTokenExpiresAt > now;
}

export function openGitHubConnectIntent(userId: string): TaskStoreEffect<string> {
  return openStateIntent({
    flow: OAUTH_INTENT_FLOW.GITHUB_CONNECT,
    userId,
    organizationId: null,
    provider: null,
    lifetime: GITHUB_CONNECT_INTENT_LIFETIME,
  });
}

export function claimGitHubConnectIntent(
  intentId: string,
  userId: string,
): TaskStoreEffect<GitHubConnectClaim> {
  return Effect.map(
    readStateIntent({
      flow: OAUTH_INTENT_FLOW.GITHUB_CONNECT,
      provider: null,
      state: intentId,
    }),
    Option.match({
      onNone: () => GITHUB_CONNECT_CLAIM.EXPIRED,
      onSome: (standing) =>
        standing.userId === userId
          ? GITHUB_CONNECT_CLAIM.CLAIMED
          : GITHUB_CONNECT_CLAIM.OTHER_ACCOUNT,
    }),
  );
}

export function githubConnection(userId: string): TaskStoreEffect<GitHubConnection> {
  return Effect.gen(function* () {
    const now = DateTime.toDate(yield* DateTime.now);
    const row = yield* findNewestGitHubAccount(userId);

    return { connected: Option.exists(row, (tokens) => usableAt(tokens, now)), login: null };
  });
}
