import {
  GITHUB_CONNECT_CLAIM,
  type GitHubConnectClaim,
  type GitHubConnection,
} from "@repo/features/github-connection-wire";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { and, desc, eq, isNull } from "drizzle-orm";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { OAUTH_INTENT_FLOW } from "../oauth-intent-vocabulary.js";
import { account } from "../schemas/auth.js";
import { InstantColumnSchema } from "./columns.js";
import { openStateIntent, readStateIntent } from "./oauth-intent-store.js";
import type { TaskStoreEffect } from "./task-store.js";

const GITHUB_CONNECT_INTENT_LIFETIME = Duration.minutes(10);

const GitHubAccountTokensSchema = Schema.Struct({
  login: Schema.NullOr(Schema.String),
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
          login: account.login,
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

const updateUnnamedAccount = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    githubUserId: Schema.String,
    login: Schema.String,
  }),
  execute: ({ userId, githubUserId, login }) =>
    Database.use((db) =>
      db
        .update(account)
        .set({ login })
        .where(
          and(
            eq(account.userId, userId),
            eq(account.providerId, SOCIAL_PROVIDER.GITHUB),
            eq(account.accountId, githubUserId),
            isNull(account.login),
          ),
        ),
    ),
});

function usableAt(row: GitHubAccountTokens, now: Date): boolean {
  if (row.accessToken === null || row.refreshToken === null) return false;

  if (row.accessTokenExpiresAt === null) return false;

  if (row.accessTokenExpiresAt > now) return true;

  return row.refreshTokenExpiresAt === null || row.refreshTokenExpiresAt > now;
}

export function openGitHubConnectIntent(db: MemberDatabase): TaskStoreEffect<string> {
  return openStateIntent({
    flow: OAUTH_INTENT_FLOW.GITHUB_CONNECT,
    userId: db.userId,
    organizationId: null,
    provider: null,
    lifetime: GITHUB_CONNECT_INTENT_LIFETIME,
  });
}

export function claimGitHubConnectIntent(
  db: MemberDatabase,
  intentId: string,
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
        standing.userId === db.userId
          ? GITHUB_CONNECT_CLAIM.CLAIMED
          : GITHUB_CONNECT_CLAIM.OTHER_ACCOUNT,
    }),
  );
}

export function githubConnection(db: MemberDatabase): TaskStoreEffect<GitHubConnection> {
  return Effect.gen(function* () {
    const now = DateTime.toDate(yield* DateTime.now);
    const row = yield* findNewestGitHubAccount(db.userId);

    const usable = Option.filter(row, (tokens) => usableAt(tokens, now));

    return {
      connected: Option.isSome(usable),
      login: Option.getOrNull(Option.map(usable, (tokens) => tokens.login)),
    };
  });
}

export function fillGitHubLogin(
  db: MemberDatabase,
  githubUserId: string,
  login: string,
): TaskStoreEffect<void> {
  return updateUnnamedAccount({ userId: db.userId, githubUserId, login });
}
