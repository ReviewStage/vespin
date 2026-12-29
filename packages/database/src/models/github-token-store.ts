import { GITHUB_TOKEN_STATUS, type GitHubTokenStatus } from "@repo/features/github-token-wire";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { and, asc, desc, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { account } from "../schemas/auth.js";
import { githubPersonalToken } from "../schemas/github-personal-token.js";
import { InstantColumnSchema } from "./columns.js";
import { forgetRepositoryReads } from "./github-repository-reads.js";
import type { SealedGitHubToken } from "./provider-key-seal.js";
import type { TaskStoreEffect } from "./task-store.js";

const GITHUB_APP_SCOPE = "";

const StatusSchema = Schema.Literals(Object.values(GITHUB_TOKEN_STATUS));

export type GitHubTokenRow = RowOf<typeof findRow>;

export type OwnedGitHubTokenRow = RowOf<typeof findEveryRow>;

export interface GitHubTokenFacts {
  readonly hint: string;
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly expiresAt: Date | null;
}

const ROW_COLUMNS = {
  keyVersion: githubPersonalToken.keyVersion,
  sealedDataKey: githubPersonalToken.sealedDataKey,
  sealedToken: githubPersonalToken.sealedToken,
  hint: githubPersonalToken.hint,
  githubUserId: githubPersonalToken.githubUserId,
  githubLogin: githubPersonalToken.githubLogin,
  expiresAt: githubPersonalToken.expiresAt,
  status: githubPersonalToken.status,
  statusAt: githubPersonalToken.statusAt,
  createdAt: githubPersonalToken.createdAt,
} as const;

const findRow = findRowOption({
  Request: Schema.String,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(githubPersonalToken)
        .where(eq(githubPersonalToken.userId, userId))
        .limit(1),
    ),
});

const findEveryRow = findRows({
  Request: Schema.Void,
  execute: () =>
    Database.use((db) =>
      db
        .select({ userId: githubPersonalToken.userId, ...ROW_COLUMNS })
        .from(githubPersonalToken)
        .orderBy(asc(githubPersonalToken.userId)),
    ),
});

const findLinkedGitHubIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ githubUserId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ githubUserId: account.accountId })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, SOCIAL_PROVIDER.GITHUB)))
        .orderBy(desc(account.updatedAt)),
    ),
});

const upsertRow = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    keyVersion: Schema.Int,
    sealedDataKey: Schema.String,
    sealedToken: Schema.String,
    hint: Schema.String,
    githubUserId: Schema.String,
    githubLogin: Schema.String,
    expiresAt: Schema.NullOr(Schema.Date),
    now: Schema.Date,
  }),
  execute: (write) => {
    const row = {
      keyVersion: write.keyVersion,
      sealedDataKey: write.sealedDataKey,
      sealedToken: write.sealedToken,
      hint: write.hint,
      githubUserId: write.githubUserId,
      githubLogin: write.githubLogin,
      expiresAt: write.expiresAt,
      status: GITHUB_TOKEN_STATUS.VERIFIED,
      statusAt: write.now,
      createdAt: write.now,
    };

    return Database.use((db) =>
      db
        .insert(githubPersonalToken)
        .values({ userId: write.userId, ...row })
        .onConflictDoUpdate({ target: githubPersonalToken.userId, set: row }),
    );
  },
});

const deleteRow = SqlSchema.void({
  Request: Schema.String,
  execute: (userId) =>
    Database.use((db) =>
      db.delete(githubPersonalToken).where(eq(githubPersonalToken.userId, userId)),
    ),
});

const updateStatus = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    sealedToken: Schema.String,
    status: StatusSchema,
    now: Schema.Date,
  }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(githubPersonalToken)
        .set({ status: write.status, statusAt: write.now })
        .where(
          and(
            eq(githubPersonalToken.userId, write.userId),
            eq(githubPersonalToken.sealedToken, write.sealedToken),
          ),
        ),
    ),
});

const rewrapRow = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    fromVersion: Schema.Int,
    sealedToken: Schema.String,
    keyVersion: Schema.Int,
    sealedDataKey: Schema.String,
  }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: (write) =>
    Database.use((db) =>
      db
        .update(githubPersonalToken)
        .set({ keyVersion: write.keyVersion, sealedDataKey: write.sealedDataKey })
        .where(
          and(
            eq(githubPersonalToken.userId, write.userId),
            eq(githubPersonalToken.keyVersion, write.fromVersion),
            eq(githubPersonalToken.sealedToken, write.sealedToken),
          ),
        )
        .returning({ userId: githubPersonalToken.userId }),
    ),
});

const AccountTokenRowSchema = Schema.Struct({
  id: Schema.String,
  accessToken: Schema.NullOr(Schema.String),
  refreshToken: Schema.NullOr(Schema.String),
  accessTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
  refreshTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
});

export type AccountTokenRow = typeof AccountTokenRowSchema.Type;

export const lockGithubAccount = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: AccountTokenRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          id: account.id,
          accessToken: account.accessToken,
          refreshToken: account.refreshToken,
          accessTokenExpiresAt: account.accessTokenExpiresAt,
          refreshTokenExpiresAt: account.refreshTokenExpiresAt,
        })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, SOCIAL_PROVIDER.GITHUB)))
        .orderBy(desc(account.updatedAt))
        .limit(1)
        .for("update"),
    ),
});

const SealedTokensSchema = Schema.Struct({
  id: Schema.String,
  accessToken: Schema.String,
  refreshToken: Schema.String,
  accessTokenExpiresAt: Schema.Date,
  refreshTokenExpiresAt: Schema.Date,
  updatedAt: Schema.Date,
});

export const writeSealedTokens = SqlSchema.void({
  Request: Schema.Struct({
    ...SealedTokensSchema.fields,
    login: Schema.optionalKey(Schema.String),
  }),
  execute: (sealed) =>
    Database.use((db) =>
      db
        .update(account)
        .set({
          login: sealed.login,
          accessToken: sealed.accessToken,
          refreshToken: sealed.refreshToken,
          accessTokenExpiresAt: sealed.accessTokenExpiresAt,
          refreshTokenExpiresAt: sealed.refreshTokenExpiresAt,
          updatedAt: sealed.updatedAt,
        })
        .where(eq(account.id, sealed.id)),
    ),
});

const GithubHolderSchema = Schema.Struct({ id: Schema.String, userId: Schema.String });

export const lockGithubHolders = SqlSchema.findAll({
  Request: Schema.String,
  Result: GithubHolderSchema,
  execute: (githubUserId) =>
    Database.use((db) =>
      db
        .select({ id: account.id, userId: account.userId })
        .from(account)
        .where(
          and(eq(account.providerId, SOCIAL_PROVIDER.GITHUB), eq(account.accountId, githubUserId)),
        )
        .orderBy(desc(account.updatedAt))
        .for("update"),
    ),
});

export const insertGithubAccount = SqlSchema.void({
  Request: Schema.Struct({
    ...SealedTokensSchema.fields,
    userId: Schema.String,
    githubUserId: Schema.String,
    login: Schema.String,
  }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(account).values({
        id: row.id,
        accountId: row.githubUserId,
        login: row.login,
        providerId: SOCIAL_PROVIDER.GITHUB,
        userId: row.userId,
        accessToken: row.accessToken,
        refreshToken: row.refreshToken,
        accessTokenExpiresAt: row.accessTokenExpiresAt,
        refreshTokenExpiresAt: row.refreshTokenExpiresAt,
        scope: GITHUB_APP_SCOPE,
        createdAt: row.updatedAt,
        updatedAt: row.updatedAt,
      }),
    ),
});

export const clearGithubTokensOf = SqlSchema.void({
  Request: Schema.Struct({ githubUserId: Schema.String, updatedAt: Schema.Date }),
  execute: ({ githubUserId, updatedAt }) =>
    Database.use((db) =>
      db
        .update(account)
        .set({
          accessToken: null,
          refreshToken: null,
          idToken: null,
          accessTokenExpiresAt: null,
          refreshTokenExpiresAt: null,
          updatedAt,
        })
        .where(
          and(eq(account.providerId, SOCIAL_PROVIDER.GITHUB), eq(account.accountId, githubUserId)),
        ),
    ),
});

export function readGitHubTokenRow(
  db: MemberDatabase,
): TaskStoreEffect<GitHubTokenRow | undefined> {
  return Effect.map(findRow(db.userId), Option.getOrUndefined);
}

export function linkedGitHubUserIds(db: MemberDatabase): TaskStoreEffect<readonly string[]> {
  return Effect.map(findLinkedGitHubIds(db.userId), (rows) => rows.map((row) => row.githubUserId));
}

export function saveGitHubToken(
  db: MemberDatabase,
  sealed: SealedGitHubToken,
  facts: GitHubTokenFacts,
  now: Date,
): TaskStoreEffect<void> {
  return Effect.andThen(
    upsertRow({ userId: db.userId, ...sealed, ...facts, now }),
    forgetRepositoryReads(db),
  );
}

export function removeGitHubToken(db: MemberDatabase): TaskStoreEffect<void> {
  return Effect.andThen(deleteRow(db.userId), forgetRepositoryReads(db));
}

export function setGitHubTokenStatus(
  db: MemberDatabase,
  sealedToken: string,
  status: GitHubTokenStatus,
  now: Date,
): TaskStoreEffect<void> {
  return updateStatus({ userId: db.userId, sealedToken, status, now });
}

export function listEveryGitHubTokenRow(): TaskStoreEffect<readonly OwnedGitHubTokenRow[]> {
  return findEveryRow(undefined);
}

export function rewrapGitHubTokenRow(
  row: OwnedGitHubTokenRow,
  rewrapped: SealedGitHubToken,
): TaskStoreEffect<boolean> {
  return Effect.map(
    rewrapRow({
      userId: row.userId,
      fromVersion: row.keyVersion,
      sealedToken: row.sealedToken,
      keyVersion: rewrapped.keyVersion,
      sealedDataKey: rewrapped.sealedDataKey,
    }),
    (moved) => moved.length > 0,
  );
}
