import { createPrivateKey, createSign, type KeyObject } from "node:crypto";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import {
  GITHUB_ACCOUNT_TYPE,
  GITHUB_INSTALLATION_STATUS,
  type GitHubAccountType,
  type GitHubInstallationStatus,
} from "@repo/database/github-installation-vocabulary";
import { InstantColumnSchema } from "@repo/database/models/columns";
import {
  noteGitHubRepository,
  type RepositorySighting,
} from "@repo/database/models/github-repositories";
import { account } from "@repo/database/schemas/auth";
import {
  byLastPushed,
  GITHUB_ACCESS,
  GITHUB_REPOSITORY_SELECTION,
  type GitHubAccess,
  type GitHubRepositorySelection,
} from "@repo/features/github-repositories-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  REPOSITORY_UNREACHED,
  type RepositoryUnreached,
} from "@repo/features/repository-reach-wire";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import {
  AUTHORIZATION_PART,
  type AuthorizationPart,
  type CheckedMemberToken,
  checkMemberToken,
  GitHub,
  type GitHubAnswer,
  type GitHubClient,
  type GitHubFailure,
  type GitHubHoldStore,
  type GitHubMemberToken,
  GitHubMemberTokens,
  type GitHubMemberTokensUnavailable,
  type GitHubNotFound,
  type GitHubThrottleGroups,
  GitHubUnreadable,
  type InstallationGrant,
  MEMBER_TOKEN_UNREACHED,
  type MemberTokenRefusal,
  type MemberTokenUnreached,
  memberRepositories,
  memberRepositoryReadable,
  memberToken,
  REACHED_BY,
  reachRepository,
} from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { generateRandomString, symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { generateCodeChallenge } from "better-auth/oauth2";
import { and, desc, eq } from "drizzle-orm";
import {
  Cache,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Data,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Redacted,
  Result,
  Schema,
  type Scope,
} from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SqlClient, SqlSchema } from "effect/sql";
import { AUTH_SECRET_ENVIRONMENT, GITHUB_APP_ENVIRONMENT } from "../auth/auth-deployment.js";
import { type GitHubRepository, text } from "../core.js";
import { HostedEnvironment, present, presentSecret } from "../environment.js";
import {
  carryOverUnchecked,
  checkedAppRepositoryIds,
  checkedIn,
  type InstallationRepositories,
  installationsOfWorkspace,
  mendInstallationStatus,
  type WorkspaceInstallation,
} from "./github-installations.js";
import { memberTokensOver } from "./github-token.js";

const GITHUB_AUTHORIZE_ENDPOINT = "https://github.com/login/oauth/authorize";
const GITHUB_APPS = "https://github.com/apps";
const GITHUB_WEB = "https://github.com";

export const GITHUB_USER_AGENT = `${PRODUCT_NAME.toLowerCase()}-github-app`;

const APP_JWT = {
  ISSUED_BACK_SECONDS: 60,
  LIFETIME_SECONDS: 8 * 60,
  ALGORITHM: "RS256",
  SIGNATURE: "RSA-SHA256",
} as const;

export const USER_TOKEN_REFRESH_MARGIN_MS = 60_000;

const ACCOUNT_ID_LENGTH = 32;

const GITHUB_APP_SCOPE = "";

const PKCE_METHOD = "S256";

const CI_READ_PERMISSIONS = { checks: "read", statuses: "read", actions: "read" } as const;

const ISSUES_PERMISSION = "issues";

const MERGE_QUEUES_PERMISSION = "merge_queues";

const MERGE_QUEUE_WRITE_PERMISSIONS = { [MERGE_QUEUES_PERMISSION]: "write" } as const;

const INSTALLATION_TOKEN_PERMISSIONS = {
  LIST: { metadata: "read" },
  READ: { contents: "read" },
  ISSUES: { issues: "read" },
  PULL_REQUESTS: { contents: "read", pull_requests: "read" },
  PULL_REQUESTS_READING_CI: { contents: "read", pull_requests: "read", ...CI_READ_PERMISSIONS },
  WRITE: { contents: "write", pull_requests: "write" },
  WRITE_READING_CI: { contents: "write", pull_requests: "write", ...CI_READ_PERMISSIONS },
  COMMENT: { issues: "write", pull_requests: "write" },
  COMMENT_ON_PULL_REQUESTS: { pull_requests: "write" },
} as const;

type InstallationTokenPermissions = Readonly<Record<string, "read" | "write">>;

const KEPT = {
  CAPACITY: 1_024,
  REACH_TTL: Duration.minutes(5),
  GRANT_TTL: Duration.minutes(1),
} as const;

const TOKEN_LIFE = {
  READ: Duration.minutes(10),
  SANDBOX: Duration.minutes(45),
} as const;

const MINT_UNREACHED_STATUS = 422;

const TOKEN_REPOSITORIES_MAX = 500;

interface InstallationTokenRequest {
  readonly repositories?: readonly string[];
  readonly permissions: InstallationTokenPermissions;
}

export const GitHubAppThrottle = Context.Reference<GitHubThrottleGroups | undefined>(
  "@repo/service/GitHubAppThrottle",
  { defaultValue: () => undefined },
);

export interface GitHubBearer {
  readonly client: GitHubClient;
  readonly token: Redacted.Redacted;
}

const GITHUB_NOREPLY_DOMAIN = "users.noreply.github.com";

const BOT_LOGIN_SUFFIX = "[bot]";

export const PAGING = { PER_PAGE: 100, MAX_PAGES: 50 } as const;

const BODY_STREAM = Schema.instanceOf(ReadableStream);

const ACCOUNT_TYPES: readonly GitHubAccountType[] = Object.values(GITHUB_ACCOUNT_TYPE);

export interface GitHubAppSettings {
  readonly appId: string;
  readonly slug: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly privateKey: Redacted.Redacted;
  readonly sessionSecret: Redacted.Redacted;
}

interface GitHubInstallation {
  readonly id: number;
  readonly accountLogin: string | undefined;
  readonly accountId: number | undefined;
  readonly accountType: GitHubAccountType | undefined;
  readonly repositorySelection: GitHubRepositorySelection;
  readonly ciReadable: boolean;
  readonly issuesReadable: boolean;
  readonly issuesWritable: boolean;
  readonly mergeQueuesWritable: boolean;
  readonly suspended: boolean;
}

export interface WorkspaceListing {
  readonly repositories: readonly GitHubRepository[];
  readonly installations: readonly {
    readonly installationId: number;
    readonly login?: string;
    readonly repositorySelection: GitHubRepositorySelection;
  }[];
  readonly granted: readonly InstallationRepositories[];
}

export interface GitHubUser {
  readonly id: number;
  readonly login: string;
  readonly name: string | undefined;
}

/** @public */
export class GitHubAppNotConfigured extends Data.TaggedError("GitHubAppNotConfigured")<{
  readonly missing: readonly string[];
}> {
  override get message(): string {
    return `The GitHub App is not configured on this deployment: ${this.missing.join(", ")}`;
  }
}

export const GITHUB_FAILURE = {
  TRANSPORT: "transport",
  UNREADABLE: "unreadable",
} as const;

type GitHubOAuthFailure = (typeof GITHUB_FAILURE)[keyof typeof GITHUB_FAILURE];

export class GitHubUnavailable extends Data.TaggedError("GitHubUnavailable")<{
  readonly reason: GitHubOAuthFailure;
}> {
  override get message(): string {
    return `GitHub could not be read: ${this.reason}`;
  }
}

const SIGN_IN_REQUIRED = {
  NO_GITHUB_ACCOUNT: "no-github-account",
  BEFORE_THE_APP: "before-the-app",
  REFRESH_REFUSED: "refresh-refused",
  UNREADABLE_TOKEN: "unreadable-token",
} as const;

type SignInRequiredReason = (typeof SIGN_IN_REQUIRED)[keyof typeof SIGN_IN_REQUIRED];

class GitHubSignInRequired extends Data.TaggedError("GitHubSignInRequired")<{
  readonly reason: SignInRequiredReason;
}> {
  override get message(): string {
    return `The account must sign in with GitHub again: ${this.reason}`;
  }
}

export type GitHubReadFailure = GitHubAppNotConfigured | GitHubUnavailable | GitHubFailure;

export type GitHubWorkspaceReadFailure =
  | GitHubReadFailure
  | StoreFailure
  | GitHubMemberTokensUnavailable;

export type GitHubUserReadFailure = GitHubReadFailure | GitHubSignInRequired | StoreFailure;

type GitHubRepositoryUnreached = Exclude<
  RepositoryUnreached,
  { readonly reason: typeof REPOSITORY_UNREACHED.OTHER_WORKSPACE }
>;

export interface ReachedRepository {
  readonly repository: GitHubRepository;
  readonly access: GitHubAccess;
}

type GitHubRepositoryReach = Result.Result<ReachedRepository, GitHubRepositoryUnreached>;

interface ReachedThroughApp {
  readonly access: typeof GITHUB_ACCESS.APP;
  readonly installation: GitHubInstallation;
  readonly repository: GitHubRepository;
}

interface ReachedOnToken {
  readonly access: typeof GITHUB_ACCESS.TOKEN;
  readonly member: string;
  readonly repository: GitHubRepository;
}

type ReachResult = Result.Result<ReachedThroughApp | ReachedOnToken, GitHubRepositoryUnreached>;

class ReachKey extends Data.Class<{
  readonly organizationId: string;
  readonly fullName: string;
  readonly member: string | undefined;
}> {}

class GrantKey extends Data.Class<{
  readonly installationId: number;
  readonly checked: string;
}> {}

export type GitHubTokenAccess =
  | { readonly kind: typeof GITHUB_ACCESS.APP }
  | {
      readonly kind: typeof GITHUB_ACCESS.TOKEN;
      readonly githubLogin: string;
      readonly githubUserId: string;
      readonly markInvalid: GitHubMemberToken["markInvalid"];
    };

export interface GitHubRepositoryToken {
  readonly repository: GitHubRepository;
  readonly bearer: GitHubBearer;
  readonly access: GitHubTokenAccess;
}

export const REPOSITORY_SET_UNREACHED = {
  UNREACHED: "unreached",
  TOKEN: "token",
  OTHER_INSTALLATION: "other-installation",
} as const;

type RepositorySetUnreached =
  | {
      readonly why: typeof REPOSITORY_SET_UNREACHED.UNREACHED;
      readonly unreached: GitHubRepositoryUnreached;
    }
  | {
      readonly why:
        | typeof REPOSITORY_SET_UNREACHED.TOKEN
        | typeof REPOSITORY_SET_UNREACHED.OTHER_INSTALLATION;
      readonly repository: string;
    };

interface GitHubRepositoriesToken {
  readonly repositories: readonly GitHubRepository[];
  readonly bearer: GitHubBearer;
  readonly access: { readonly kind: typeof GITHUB_ACCESS.APP };
}

type HeldToken = Omit<GitHubRepositoryToken, "repository">;

interface GitHubAuthorizeRequest {
  readonly redirectUri: string;
  readonly state: string;
  readonly codeVerifier: string;
}

export interface GitHubAuthorizeReturn {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
}

export interface GitHubAppService {
  readonly installUrl: Effect.Effect<string, GitHubAppNotConfigured>;
  readonly botLogin: Effect.Effect<string, GitHubAppNotConfigured>;
  readonly appJwt: Effect.Effect<Redacted.Redacted, GitHubAppNotConfigured>;
  readonly installation: (
    installationId: number,
  ) => Effect.Effect<Option.Option<GitHubInstallation>, GitHubReadFailure>;
  readonly authorizeUrl: (
    request: GitHubAuthorizeRequest,
  ) => Effect.Effect<string, GitHubAppNotConfigured>;
  readonly authorizedInstallations: (
    returned: GitHubAuthorizeReturn,
    installer: Option.Option<string>,
  ) => Effect.Effect<
    Option.Option<readonly GitHubInstallation[]>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly workspaceRepositories: (
    organizationId: string,
  ) => Effect.Effect<
    Option.Option<readonly GitHubRepository[]>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly workspaceListing: (
    organizationId: string,
  ) => Effect.Effect<
    Option.Option<WorkspaceListing>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly memberRepositories: (
    member: string,
  ) => Effect.Effect<
    Option.Option<readonly GitHubRepository[]>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly memberRepositoryReadable: (
    member: string,
    fullName: string,
  ) => Effect.Effect<
    Option.Option<boolean>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoryReach: (
    organizationId: string,
    fullName: string,
    member: string | undefined,
  ) => Effect.Effect<
    GitHubRepositoryReach,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoryReadToken: (
    organizationId: string,
    fullName: string,
    member: string | undefined,
  ) => Effect.Effect<
    Option.Option<GitHubRepositoryToken>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoryPullRequestToken: (
    organizationId: string,
    fullName: string,
    member: string | undefined,
  ) => Effect.Effect<
    Option.Option<GitHubRepositoryToken>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoryIssueToken: (
    organizationId: string,
    fullName: string,
    member: string | undefined,
  ) => Effect.Effect<
    Option.Option<GitHubRepositoryToken>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoryWriteToken: (
    organizationId: string,
    fullName: string,
    member: string | undefined,
  ) => Effect.Effect<
    Option.Option<GitHubRepositoryToken>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoryCommentToken: (
    organizationId: string,
    fullName: string,
  ) => Effect.Effect<
    Option.Option<GitHubRepositoryToken>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositorySetReach: (
    organizationId: string,
    fullNames: readonly string[],
    member: string | undefined,
  ) => Effect.Effect<
    Result.Result<readonly GitHubRepository[], RepositorySetUnreached>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoriesWriteToken: (
    organizationId: string,
    fullNames: readonly string[],
    member: string | undefined,
  ) => Effect.Effect<
    Result.Result<GitHubRepositoriesToken, RepositorySetUnreached>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoriesReadToken: (
    organizationId: string,
    fullNames: readonly string[],
    member: string | undefined,
  ) => Effect.Effect<
    Result.Result<GitHubRepositoriesToken, RepositorySetUnreached>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly repositoriesPullRequestTokens: (
    organizationId: string,
    fullNames: readonly string[],
  ) => Effect.Effect<
    readonly GitHubRepositoriesToken[],
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly workspaceWriteToken: (
    organizationId: string,
    owner?: string,
  ) => Effect.Effect<
    Option.Option<{
      readonly bearer: GitHubBearer;
      readonly account: string | undefined;
    }>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly workspaceReadToken: (
    organizationId: string,
    owner?: string,
  ) => Effect.Effect<
    Option.Option<{
      readonly bearer: GitHubBearer;
      readonly account: string | undefined;
    }>,
    GitHubWorkspaceReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
  readonly appBot: (bearer: GitHubBearer) => Effect.Effect<GitHubUser, GitHubReadFailure>;
  readonly checkMemberToken: (
    token: Redacted.Redacted<string>,
  ) => Effect.Effect<Result.Result<CheckedMemberToken, MemberTokenRefusal>, GitHubAppNotConfigured>;
  readonly memberBearer: (
    token: Redacted.Redacted,
  ) => Effect.Effect<GitHubBearer, GitHubAppNotConfigured>;
  readonly tokenUser: (bearer: GitHubBearer) => Effect.Effect<GitHubUser, GitHubReadFailure>;
  readonly userToken: (
    userId: string,
  ) => Effect.Effect<GitHubBearer, GitHubUserReadFailure, HttpClient.HttpClient | DatabaseServices>;
  readonly revokeUserGrant: (
    token: Redacted.Redacted,
  ) => Effect.Effect<void, GitHubReadFailure, HttpClient.HttpClient>;
  readonly userPusher: (
    userId: string,
    fullName: string,
  ) => Effect.Effect<
    Option.Option<GitHubPusher>,
    GitHubUserReadFailure,
    HttpClient.HttpClient | DatabaseServices
  >;
}

interface GitHubPusher {
  readonly user: GitHubUser;
  readonly bearer: GitHubBearer;
}

export class GitHubApp extends Context.Service<GitHubApp, GitHubAppService>()("GitHubApp") {
  static layer(
    settings: GitHubAppSettings | undefined,
    missing: readonly string[] = [],
    tokenKeys: Redacted.Redacted | undefined = undefined,
  ): Layer.Layer<GitHubApp, never, GitHubAppNeeds> {
    return Layer.effect(GitHubApp, githubAppService(settings, missing, tokenKeys));
  }
}

interface ReadySettings extends GitHubAppSettings {
  readonly signingKey: KeyObject;
}

const InstallationSchema = Schema.Struct({
  id: Schema.Number,
  account: Schema.NullOr(
    Schema.Struct({
      login: Schema.optional(Schema.String),
      id: Schema.optional(Schema.Number),
      type: Schema.optional(Schema.String),
    }),
  ),
  repository_selection: Schema.Literals(Object.values(GITHUB_REPOSITORY_SELECTION)),
  permissions: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  suspended_at: Schema.optional(Schema.NullOr(Schema.String)),
});

type InstallationRecord = typeof InstallationSchema.Type;

const _UserInstallationsSchema = Schema.Struct({ installations: Schema.Array(InstallationSchema) });

const RepositorySchema = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  full_name: Schema.String,
  owner: Schema.Struct({ login: Schema.String }),
  private: Schema.Boolean,
  default_branch: Schema.String,
  updated_at: Schema.NullOr(Schema.DateFromString),
  pushed_at: Schema.optional(Schema.NullOr(Schema.DateFromString)),
});

type RepositoryRecord = typeof RepositorySchema.Type;

const _InstallationRepositoriesSchema = Schema.Struct({
  repositories: Schema.Array(RepositorySchema),
});

const RefreshedTokensSchema = Schema.Struct({
  access_token: Schema.String,
  expires_in: Schema.Number,
  refresh_token: Schema.String,
  refresh_token_expires_in: Schema.Number,
});

const TokenRefusalSchema = Schema.Struct({ error: Schema.String });
const RefreshAnswerSchema = Schema.Union([RefreshedTokensSchema, TokenRefusalSchema]);

const ExchangedTokenSchema = Schema.Struct({ access_token: Schema.String });

const ExchangeAnswerSchema = Schema.Union([
  RefreshedTokensSchema,
  ExchangedTokenSchema,
  TokenRefusalSchema,
]);

const UserSchema = Schema.Struct({
  id: Schema.Number,
  login: Schema.String,
  name: Schema.optional(Schema.NullOr(Schema.String)),
});

type UserRecord = typeof UserSchema.Type;

const RepositoryPermissionsSchema = Schema.Struct({
  permissions: Schema.optional(Schema.Struct({ push: Schema.Boolean })),
});

const AccountTokenRowSchema = Schema.Struct({
  id: Schema.String,
  accessToken: Schema.NullOr(Schema.String),
  refreshToken: Schema.NullOr(Schema.String),
  accessTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
  refreshTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
});

type AccountTokenRow = typeof AccountTokenRowSchema.Type;

const lockGithubAccount = SqlSchema.findOneOption({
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

const writeSealedTokens = SqlSchema.void({
  Request: SealedTokensSchema,
  execute: (sealed) =>
    Database.use((db) =>
      db
        .update(account)
        .set({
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

const lockGithubHolders = SqlSchema.findAll({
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

const insertGithubAccount = SqlSchema.void({
  Request: Schema.Struct({
    ...SealedTokensSchema.fields,
    userId: Schema.String,
    githubUserId: Schema.String,
  }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(account).values({
        id: row.id,
        accountId: row.githubUserId,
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

const clearGithubTokensOf = SqlSchema.void({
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

function base64url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function signAppJwt(settings: ReadySettings, nowMs: number): string {
  const issuedAt = Math.floor(nowMs / 1000) - APP_JWT.ISSUED_BACK_SECONDS;
  const header = base64url(JSON.stringify({ alg: APP_JWT.ALGORITHM, typ: "JWT" }));

  const payload = base64url(
    JSON.stringify({
      iat: issuedAt,
      exp: issuedAt + APP_JWT.ISSUED_BACK_SECONDS + APP_JWT.LIFETIME_SECONDS,
      iss: settings.appId,
    }),
  );

  const signature = createSign(APP_JWT.SIGNATURE)
    .update(`${header}.${payload}`)
    .end()
    .sign(settings.signingKey, "base64url");

  return `${header}.${payload}.${signature}`;
}

function privateKeyOf(pem: Redacted.Redacted): KeyObject | undefined {
  try {
    return createPrivateKey(Redacted.value(pem).replaceAll("\\n", "\n"));
  } catch {
    return undefined;
  }
}

function installationOf(record: InstallationRecord): GitHubInstallation {
  const granted = record.permissions ?? {};

  return {
    id: record.id,
    accountLogin: record.account?.login,
    accountId: record.account?.id,
    accountType: ACCOUNT_TYPES.find((type) => type === record.account?.type),
    repositorySelection: record.repository_selection,
    ciReadable: Object.keys(CI_READ_PERMISSIONS).every((permission) => permission in granted),
    issuesReadable: ISSUES_PERMISSION in granted,
    issuesWritable: granted[ISSUES_PERMISSION] === "write",
    mergeQueuesWritable: granted[MERGE_QUEUES_PERMISSION] === "write",
    suspended: record.suspended_at !== undefined && record.suspended_at !== null,
  };
}

function writePermissionsOn(installation: GitHubInstallation) {
  return {
    ...(installation.ciReadable
      ? INSTALLATION_TOKEN_PERMISSIONS.WRITE_READING_CI
      : INSTALLATION_TOKEN_PERMISSIONS.WRITE),
    ...(installation.mergeQueuesWritable && MERGE_QUEUE_WRITE_PERMISSIONS),
  };
}

interface TokenGrant {
  readonly permissionsOn: (installation: GitHubInstallation) => InstallationTokenPermissions;
  readonly lifetime: Duration.Duration;
}

const TOKEN_GRANT = {
  WRITE: { permissionsOn: writePermissionsOn, lifetime: TOKEN_LIFE.SANDBOX },
  READ: { permissionsOn: () => INSTALLATION_TOKEN_PERMISSIONS.READ, lifetime: TOKEN_LIFE.READ },
} as const satisfies Record<string, TokenGrant>;

function installationSettingsUrl(installation: GitHubInstallation): string {
  return installation.accountType === GITHUB_ACCOUNT_TYPE.ORGANIZATION &&
    installation.accountLogin !== undefined
    ? `${GITHUB_WEB}/organizations/${installation.accountLogin}/settings/installations/${installation.id}`
    : `${GITHUB_WEB}/settings/installations/${installation.id}`;
}

function userOf(record: UserRecord): GitHubUser {
  return { id: record.id, login: record.login, name: text(record.name ?? undefined) };
}

export function clearRevokedAuthorization(
  githubUserId: number,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    clearGithubTokensOf({ githubUserId: String(githubUserId), updatedAt: new Date(now) }),
  );
}

export function noreplyAddress(user: GitHubUser): string {
  return `${user.id}+${user.login}@${GITHUB_NOREPLY_DOMAIN}`;
}

function repositoryOf(record: RepositoryRecord): GitHubRepository {
  const repository: GitHubRepository = {
    id: record.id,
    owner: record.owner.login,
    name: record.name,
    fullName: record.full_name,
    defaultBranch: record.default_branch,
    private: record.private,
    updatedAt: record.updated_at?.getTime() ?? 0,
  };

  if (record.pushed_at == null) return repository;

  return { ...repository, pushedAt: record.pushed_at.getTime() };
}

function sightingOf(record: RepositoryRecord): RepositorySighting {
  return { id: record.id, fullName: record.full_name, updatedAt: record.updated_at ?? new Date(0) };
}

function combinedRepositories(repositories: readonly GitHubRepository[]): GitHubRepository[] {
  const seen = new Set<string>();

  return [...repositories].sort(byLastPushed).filter((repository) => {
    const folded = repository.fullName.toLowerCase();

    if (seen.has(folded)) return false;
    seen.add(folded);

    return true;
  });
}

export function isChecked(checked: ReadonlySet<number>, repository: GitHubRepository): boolean {
  return repository.id !== undefined && checked.has(repository.id);
}

function sameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function oauthAnswer<A>(
  answer: Effect.Effect<GitHubAnswer, GitHubFailure>,
  schema: Schema.Decoder<A>,
): Effect.Effect<A, GitHubUnavailable> {
  return answer.pipe(
    Effect.mapError(() => new GitHubUnavailable({ reason: GITHUB_FAILURE.TRANSPORT })),
    Effect.flatMap((answered) =>
      Effect.mapError(
        Schema.decodeUnknownEffect(schema)(answered.data),
        () => new GitHubUnavailable({ reason: GITHUB_FAILURE.UNREADABLE }),
      ),
    ),
  );
}

function oauthOf(settings: ReadySettings, module: GitHub["Service"]) {
  return module.oauth({ clientId: settings.clientId, clientSecret: settings.clientSecret });
}

export function readBody<A>(
  answer: GitHubAnswer,
  schema: Schema.Decoder<A>,
): Effect.Effect<A, GitHubUnreadable> {
  return Effect.mapError(
    Schema.decodeUnknownEffect(schema)(answer.data),
    (error) => new GitHubUnreadable({ message: error.message }),
  );
}

export function readStream(
  answer: GitHubAnswer,
): Effect.Effect<ReadableStream<unknown>, GitHubUnreadable> {
  return readBody(answer, BODY_STREAM);
}

export function githubRead<A>(
  request: Effect.Effect<GitHubAnswer, GitHubFailure>,
  schema: Schema.Decoder<A>,
): Effect.Effect<A, GitHubFailure> {
  return Effect.flatMap(request, (answer) => readBody(answer, schema));
}

export function readOptional<A, E extends { readonly _tag: string }, R>(
  read: Effect.Effect<A, E | GitHubNotFound, R>,
) {
  return read.pipe(
    Effect.map(Option.some),
    Effect.catchTag("GitHubNotFound", () => Effect.succeed(Option.none<A>())),
  );
}

function installationsOnToken(
  client: GitHubClient,
): Effect.Effect<readonly GitHubInstallation[], GitHubFailure> {
  return Effect.map(
    githubRead(
      Effect.map(
        client.paginate(
          "GET /user/installations",
          { per_page: PAGING.PER_PAGE },
          { maxPages: PAGING.MAX_PAGES },
        ),
        (items) => ({ data: items }),
      ),
      Schema.Array(InstallationSchema),
    ),
    (installations) => installations.map(installationOf),
  );
}

function repositoriesOnInstallationToken(
  client: GitHubClient,
): Effect.Effect<readonly GitHubRepository[], GitHubFailure> {
  return Effect.map(
    githubRead(
      Effect.map(
        client.paginate(
          "GET /installation/repositories",
          { per_page: PAGING.PER_PAGE },
          { maxPages: PAGING.MAX_PAGES },
        ),
        (items) => ({ data: items }),
      ),
      Schema.Array(RepositorySchema),
    ),
    (repositories) => repositories.map(repositoryOf),
  );
}

export function markRefusedToken(access: GitHubTokenAccess) {
  return <A, E, R>(read: Effect.Effect<A, E, R>): Effect.Effect<A, E, R | DatabaseServices> =>
    access.kind === GITHUB_ACCESS.APP
      ? read
      : Effect.tapError(read, (failure) =>
          Predicate.isTagged(failure, "GitHubUnauthorized")
            ? Effect.ignore(access.markInvalid)
            : Effect.void,
        );
}

function unseal(
  sealed: string,
  secret: Redacted.Redacted,
): Effect.Effect<Redacted.Redacted, GitHubSignInRequired> {
  return Effect.tryPromise({
    try: () => symmetricDecrypt({ key: Redacted.value(secret), data: sealed }),
    catch: () => new GitHubSignInRequired({ reason: SIGN_IN_REQUIRED.UNREADABLE_TOKEN }),
  }).pipe(Effect.map(Redacted.make));
}

function seal(token: string, secret: Redacted.Redacted): Effect.Effect<string> {
  return Effect.promise(() => symmetricEncrypt({ key: Redacted.value(secret), data: token }));
}

const refreshTokens = /* @__PURE__ */ Effect.fn("web/githubRefreshTokens")(function* (
  settings: ReadySettings,
  module: GitHub["Service"],
  refreshToken: Redacted.Redacted<string>,
): Effect.fn.Return<typeof RefreshedTokensSchema.Type, GitHubUnavailable | GitHubSignInRequired> {
  const answer = yield* oauthAnswer(
    oauthOf(settings, module).refreshToken(refreshToken),
    RefreshAnswerSchema,
  );

  if ("error" in answer) {
    return yield* new GitHubSignInRequired({ reason: SIGN_IN_REQUIRED.REFRESH_REFUSED });
  }

  return answer;
});

const tokenOfRow = /* @__PURE__ */ Effect.fn("web/githubTokenOfRow")(function* (
  settings: ReadySettings,
  module: GitHub["Service"],
  row: AccountTokenRow,
): Effect.fn.Return<
  Redacted.Redacted,
  GitHubUnavailable | GitHubSignInRequired | StoreFailure,
  DatabaseServices
> {
  if (row.accessToken === null) {
    return yield* new GitHubSignInRequired({ reason: SIGN_IN_REQUIRED.NO_GITHUB_ACCOUNT });
  }

  if (row.refreshToken === null || row.accessTokenExpiresAt === null) {
    return yield* new GitHubSignInRequired({ reason: SIGN_IN_REQUIRED.BEFORE_THE_APP });
  }

  const now = yield* Clock.currentTimeMillis;

  if (row.accessTokenExpiresAt.getTime() - now > USER_TOKEN_REFRESH_MARGIN_MS) {
    return yield* unseal(row.accessToken, settings.sessionSecret);
  }

  if (row.refreshTokenExpiresAt !== null && row.refreshTokenExpiresAt.getTime() <= now) {
    return yield* new GitHubSignInRequired({ reason: SIGN_IN_REQUIRED.REFRESH_REFUSED });
  }

  const refreshToken = yield* unseal(row.refreshToken, settings.sessionSecret);
  const fresh = yield* refreshTokens(settings, module, refreshToken);
  const written = yield* Clock.currentTimeMillis;
  yield* writeSealedTokens({
    id: row.id,
    accessToken: yield* seal(fresh.access_token, settings.sessionSecret),
    refreshToken: yield* seal(fresh.refresh_token, settings.sessionSecret),
    accessTokenExpiresAt: new Date(written + fresh.expires_in * 1000),
    refreshTokenExpiresAt: new Date(written + fresh.refresh_token_expires_in * 1000),
    updatedAt: new Date(written),
  });

  return Redacted.make(fresh.access_token);
});

const keepInstallerTokens = /* @__PURE__ */ Effect.fn("web/githubKeepInstallerTokens")(function* (
  settings: ReadySettings,
  installer: GitHubClient,
  userId: string,
  tokens: typeof RefreshedTokensSchema.Type,
): Effect.fn.Return<boolean, GitHubFailure | StoreFailure, DatabaseServices> {
  const githubUser = yield* githubRead(installer.request("GET /user"), UserSchema);

  const githubUserId = String(githubUser.id);
  const now = yield* Clock.currentTimeMillis;

  const sealed = {
    accessToken: yield* seal(tokens.access_token, settings.sessionSecret),
    refreshToken: yield* seal(tokens.refresh_token, settings.sessionSecret),
    accessTokenExpiresAt: new Date(now + tokens.expires_in * 1000),
    refreshTokenExpiresAt: new Date(now + tokens.refresh_token_expires_in * 1000),
    updatedAt: new Date(now),
  };

  const client = yield* SqlClient.SqlClient;

  return yield* client.withTransaction(
    Effect.gen(function* () {
      const holders = yield* lockGithubHolders(githubUserId);

      if (holders.some((holder) => holder.userId !== userId)) return false;
      const [own] = holders;

      if (own === undefined) {
        const id = generateRandomString(ACCOUNT_ID_LENGTH, "a-z", "A-Z", "0-9");
        yield* insertGithubAccount({ id, userId, githubUserId, ...sealed });
      } else {
        yield* writeSealedTokens({ id: own.id, ...sealed });
      }

      return true;
    }),
  );
});

type GitHubAppNeeds = HttpClient.HttpClient | GitHubHoldStore;

function githubAppService(
  settings: GitHubAppSettings | undefined,
  missing: readonly string[],
  tokenKeys: Redacted.Redacted | undefined,
): Effect.Effect<GitHubAppService, never, GitHubAppNeeds | Scope.Scope> {
  return Effect.gen(function* () {
    const throttleGroups = yield* GitHubAppThrottle;

    const module =
      settings === undefined
        ? undefined
        : Context.get(
            yield* Layer.build(
              GitHub.layer({
                appId: settings.appId,
                privateKey: settings.privateKey,
                userAgent: GITHUB_USER_AGENT,
                ...(throttleGroups !== undefined && { throttleGroups }),
              }),
            ),
            GitHub,
          );

    return yield* githubAppServiceOver(settings, missing, tokenKeys, module);
  });
}

function githubAppServiceOver(
  settings: GitHubAppSettings | undefined,
  missing: readonly string[],
  tokenKeys: Redacted.Redacted | undefined,
  module: GitHub["Service"] | undefined,
): Effect.Effect<GitHubAppService> {
  const signingKey = settings === undefined ? undefined : privateKeyOf(settings.privateKey);

  const ready: Effect.Effect<ReadySettings, GitHubAppNotConfigured> =
    settings === undefined || signingKey === undefined
      ? Effect.fail(
          new GitHubAppNotConfigured({
            missing:
              signingKey === undefined && settings !== undefined
                ? [GITHUB_APP_ENVIRONMENT.PRIVATE_KEY]
                : missing,
          }),
        )
      : Effect.succeed({ ...settings, signingKey });

  const githubModule = Effect.flatMap(ready, () =>
    module === undefined
      ? Effect.die("a configured App holds no GitHub client")
      : Effect.succeed(module),
  );

  const appJwt = Effect.gen(function* () {
    const app = yield* ready;
    const now = yield* Clock.currentTimeMillis;

    return Redacted.make(signAppJwt(app, now));
  });

  const onMemberTokens = <A, E, R>(operation: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const module = yield* githubModule;
      const tokens = yield* memberTokensOver(tokenKeys);

      return yield* operation.pipe(
        Effect.provideService(GitHub, module),
        Effect.provideService(GitHubMemberTokens, tokens),
      );
    });

  const userToken = (userId: string) =>
    Effect.gen(function* () {
      const app = yield* ready;
      const module = yield* githubModule;
      const client = yield* SqlClient.SqlClient;

      const token = yield* client.withTransaction(
        Effect.gen(function* () {
          const row = yield* lockGithubAccount(userId);

          if (Option.isNone(row)) {
            return yield* new GitHubSignInRequired({ reason: SIGN_IN_REQUIRED.NO_GITHUB_ACCOUNT });
          }

          return yield* tokenOfRow(app, module, row.value);
        }),
      );

      return yield* memberBearer(token);
    });

  const installation = (installationId: number) =>
    Effect.gen(function* () {
      const module = yield* githubModule;

      const record = yield* readOptional(
        githubRead(
          module.asApp.request("GET /app/installations/{installation_id}", {
            installation_id: installationId,
          }),
          InstallationSchema,
        ),
      );

      return Option.map(record, installationOf);
    });

  const mint = (
    installationId: number,
    request: InstallationTokenRequest,
    lifetime: Duration.Duration,
  ) =>
    Effect.gen(function* () {
      const module = yield* githubModule;

      const grant: InstallationGrant = {
        installationId,
        permissions: request.permissions,
        ...(request.repositories !== undefined && { repositoryNames: request.repositories }),
      };

      const minted = yield* module.installationToken(grant, { minimumLifetime: lifetime });

      const bearer: GitHubBearer = { client: module.asInstallation(grant), token: minted.token };

      return bearer;
    });

  const memberBearer = (token: Redacted.Redacted) =>
    Effect.map(githubModule, (module): GitHubBearer => ({ client: module.asMember(token), token }));

  const connectedInstallation = (connected: WorkspaceInstallation) =>
    Effect.gen(function* () {
      const reached = yield* installation(connected.installationId);

      const status: GitHubInstallationStatus = Option.match(reached, {
        onNone: () => GITHUB_INSTALLATION_STATUS.DELETED,
        onSome: (on) =>
          on.suspended ? GITHUB_INSTALLATION_STATUS.SUSPENDED : GITHUB_INSTALLATION_STATUS.ACTIVE,
      });

      if (status !== connected.status) yield* mendInstallationStatus(connected, status);

      return reached;
    });

  const liveInstallationsOf = (connected: readonly WorkspaceInstallation[]) =>
    Effect.gen(function* () {
      const read = yield* Effect.forEach(connected, connectedInstallation);

      return read.flatMap((one) => (Option.isSome(one) && !one.value.suspended ? [one.value] : []));
    });

  const installationOnOwner = (connected: readonly WorkspaceInstallation[], owner: string) =>
    Effect.gen(function* () {
      const named = connected.filter((one) => sameName(one.accountLogin, owner));
      const others = connected.filter((one) => !sameName(one.accountLogin, owner));
      const running: GitHubInstallation[] = [];
      let lapsedOnOwner = false;

      for (const one of [...named, ...others]) {
        const read = yield* connectedInstallation(one);

        if (Option.isNone(read) || read.value.suspended) {
          lapsedOnOwner ||= sameName(one.accountLogin, owner);
          continue;
        }

        const login = read.value.accountLogin;

        if (login !== undefined && sameName(login, owner)) {
          return { onOwner: Option.some(read.value), running, lapsedOnOwner };
        }

        running.push(read.value);
      }

      return { onOwner: Option.none<GitHubInstallation>(), running, lapsedOnOwner };
    });

  const repositoriesOf = (installationId: number) =>
    Effect.flatMap(
      mint(installationId, { permissions: INSTALLATION_TOKEN_PERMISSIONS.LIST }, TOKEN_LIFE.READ),
      (minted) => repositoriesOnInstallationToken(minted.client),
    );

  const carriesUnchecked = (
    connected: readonly WorkspaceInstallation[],
    reached: GitHubInstallation,
  ) =>
    connected.some((one) => one.installationId === reached.id && one.checkedRepositoryIds === null);

  const grantedRepositoriesOf = (
    organizationId: string,
    connected: readonly WorkspaceInstallation[],
    reached: GitHubInstallation,
  ) =>
    Effect.gen(function* () {
      const granted = yield* repositoriesOf(reached.id);

      if (carriesUnchecked(connected, reached)) {
        yield* carryOverUnchecked(
          organizationId,
          reached.id,
          granted.flatMap(({ id, fullName }) => (id === undefined ? [] : [{ id, fullName }])),
        );
      }

      return granted;
    });

  const givenRepositoryOf = (reached: GitHubInstallation, fullName: string) =>
    Effect.gen(function* () {
      const parts = repositoryParts(fullName);

      const minted = yield* mint(
        reached.id,
        { repositories: [parts.repo], permissions: INSTALLATION_TOKEN_PERMISSIONS.LIST },
        TOKEN_LIFE.READ,
      ).pipe(
        Effect.map(Option.some),
        Effect.catchTag("GitHubRejected", (refused) =>
          refused.status === MINT_UNREACHED_STATUS
            ? Effect.succeed(Option.none<GitHubBearer>())
            : Effect.fail(refused),
        ),
      );

      if (Option.isNone(minted)) return Option.none<GitHubRepository>();

      const read = yield* readOptional(
        githubRead(
          minted.value.client.request("GET /repos/{owner}/{repo}", parts),
          RepositorySchema,
        ),
      );

      return Option.filter(Option.map(read, repositoryOf), (repository) =>
        sameName(repository.fullName, fullName),
      );
    });

  const workspaceListing = (organizationId: string) =>
    Effect.gen(function* () {
      const connected = yield* installationsOfWorkspace(organizationId);
      const live = yield* liveInstallationsOf(connected);

      if (live.length === 0) return Option.none<WorkspaceListing>();

      const listed = yield* Effect.forEach(live, (one) =>
        Effect.map(grantedRepositoriesOf(organizationId, connected, one), (repositories) => ({
          installationId: one.id,
          repositories,
        })),
      );

      return Option.some<WorkspaceListing>({
        repositories: combinedRepositories(listed.flatMap((one) => one.repositories)),
        installations: live.map((one) => ({
          installationId: one.id,
          ...(one.accountLogin !== undefined && { login: one.accountLogin }),
          repositorySelection: one.repositorySelection,
        })),
        granted: listed.map(({ installationId, repositories }) => ({
          installationId,
          repositoryIds: repositories.flatMap(({ id }) => (id === undefined ? [] : [id])),
        })),
      });
    });

  const movedOnInstallation = (reached: GitHubInstallation, fullName: string) =>
    Effect.gen(function* () {
      const minted = yield* mint(
        reached.id,
        { permissions: INSTALLATION_TOKEN_PERMISSIONS.LIST },
        TOKEN_LIFE.READ,
      );

      const read = yield* readOptional(
        githubRead(
          minted.client.request("GET /repos/{owner}/{repo}", repositoryParts(fullName)),
          RepositorySchema,
        ),
      ).pipe(Effect.catchTag("GitHubForbidden", () => Effect.succeed(Option.none())));

      if (Option.isNone(read) || read.value.full_name === fullName) {
        return Option.none<GitHubRepository>();
      }

      const record = read.value;
      yield* noteGitHubRepository({ ...sightingOf(record), formerly: fullName });

      return Option.some(repositoryOf(record));
    });

  const reachMoved = (installations: readonly GitHubInstallation[], fullName: string) =>
    Effect.gen(function* () {
      for (const installation of installations) {
        const moved = yield* movedOnInstallation(installation, fullName);

        if (Option.isSome(moved)) {
          const reachedMoved: ReachResult = Result.succeed({
            access: GITHUB_ACCESS.APP,
            installation,
            repository: moved.value,
          });

          return Option.some(reachedMoved);
        }
      }

      return Option.none<ReachResult>();
    });

  const installationReach = (connected: readonly WorkspaceInstallation[], fullName: string) =>
    Effect.gen(function* () {
      const [owner = ""] = fullName.split("/");
      const unreached = (failure: GitHubRepositoryUnreached): ReachResult => Result.fail(failure);

      if (connected.length === 0) {
        return unreached({ reason: REPOSITORY_UNREACHED.NOT_CONNECTED, repository: fullName });
      }

      const found = yield* installationOnOwner(connected, owner);

      if (Option.isNone(found.onOwner)) {
        if (found.lapsedOnOwner || found.running.length === 0) {
          return unreached({
            reason: REPOSITORY_UNREACHED.CONNECTION_LAPSED,
            repository: fullName,
          });
        }

        const transferred = yield* reachMoved(found.running, fullName);

        if (Option.isSome(transferred)) return transferred.value;
        const [only] = found.running;
        const connectedTo = found.running.length === 1 ? only?.accountLogin : undefined;

        return unreached({
          reason: REPOSITORY_UNREACHED.OTHER_OWNER,
          repository: fullName,
          ...(connectedTo === undefined ? undefined : { connectedTo }),
        });
      }

      const onOwner = found.onOwner.value;
      const given = yield* givenRepositoryOf(onOwner, fullName);

      if (Option.isSome(given)) {
        const repository = given.value;

        if (repository.id !== undefined) {
          yield* noteGitHubRepository({
            id: repository.id,
            fullName: repository.fullName,
            updatedAt: new Date(repository.updatedAt),
          });
        }

        const reachedThrough: ReachResult = Result.succeed({
          access: GITHUB_ACCESS.APP,
          installation: onOwner,
          repository,
        });

        return reachedThrough;
      }

      const renamed = yield* reachMoved([onOwner], fullName);

      if (Option.isSome(renamed)) return renamed.value;

      const others = (yield* liveInstallationsOf(connected)).filter((one) => one.id !== onOwner.id);

      const transferred = yield* reachMoved(others, fullName);

      if (Option.isSome(transferred)) return transferred.value;

      return unreached(
        onOwner.repositorySelection === GITHUB_REPOSITORY_SELECTION.SELECTED
          ? {
              reason: REPOSITORY_UNREACHED.NOT_SELECTED,
              repository: fullName,
              settingsUrl: installationSettingsUrl(onOwner),
            }
          : { reason: REPOSITORY_UNREACHED.GONE, repository: fullName },
      );
    });

  const checkedInstallationReach = (organizationId: string, fullName: string) =>
    Effect.gen(function* () {
      const connected = yield* installationsOfWorkspace(organizationId);
      const reached = yield* installationReach(connected, fullName);

      if (Result.isFailure(reached) || reached.success.access === GITHUB_ACCESS.TOKEN) {
        return reached;
      }

      const { installation, repository } = reached.success;

      if (carriesUnchecked(connected, installation)) {
        yield* grantedRepositoriesOf(organizationId, connected, installation);
      }

      if (isChecked(yield* checkedAppRepositoryIds(organizationId), repository)) return reached;

      const refused: ReachResult = Result.fail({
        reason: REPOSITORY_UNREACHED.UNCHECKED,
        repository: fullName,
      });

      return refused;
    });

  const unreachedOnToken = (fullName: string, unreached: MemberTokenUnreached): ReachResult => {
    if (unreached.reason === MEMBER_TOKEN_UNREACHED.TOKEN_SSO) {
      return Result.fail({ ...unreached, repository: fullName });
    }

    return Result.fail({ reason: unreached.reason, repository: fullName });
  };

  const reach = (organizationId: string, fullName: string, member: string | undefined) =>
    Effect.gen(function* () {
      const reached = yield* onMemberTokens(
        reachRepository(fullName, member, checkedInstallationReach(organizationId, fullName)),
      );

      if (reached.by === REACHED_BY.INSTALLATION) return reached.answer;
      const { answer } = reached;

      const record = Result.isSuccess(answer)
        ? answer.success
        : answer.failure.reason === MEMBER_TOKEN_UNREACHED.TOKEN_CANNOT_PUSH
          ? answer.failure.record
          : undefined;

      if (record !== undefined) {
        yield* noteGitHubRepository({
          ...sightingOf(record),
          formerly: record.full_name === fullName ? undefined : fullName,
        });
      }

      if (Result.isFailure(answer)) return unreachedOnToken(fullName, answer.failure);

      const reachedOn: ReachResult = Result.succeed({
        access: GITHUB_ACCESS.TOKEN,
        member: reached.member,
        repository: repositoryOf(answer.success),
      });

      return reachedOn;
    });

  const exchangeCode = (app: ReadySettings, returned: GitHubAuthorizeReturn) =>
    Effect.gen(function* () {
      const module = yield* githubModule;

      const answer = yield* oauthAnswer(
        oauthOf(app, module).exchangeCode({
          code: returned.code,
          redirectUrl: returned.redirectUri,
          codeVerifier: returned.codeVerifier,
        }),
        ExchangeAnswerSchema,
      );

      return "error" in answer ? Option.none() : Option.some(answer);
    });

  const revokeAuthorization = (
    app: ReadySettings,
    token: Redacted.Redacted<string>,
    revoked: AuthorizationPart,
  ) =>
    Effect.flatMap(githubModule, (module) =>
      oauthOf(app, module)
        .revoke(token, revoked)
        .pipe(Effect.mapError(() => new GitHubUnavailable({ reason: GITHUB_FAILURE.TRANSPORT }))),
    );

  return Effect.gen(function* () {
    const reaches = yield* Cache.makeWith(
      (key: ReachKey) => reach(key.organizationId, key.fullName, key.member),
      {
        capacity: KEPT.CAPACITY,
        requireServicesAt: "lookup",
        timeToLive: (exit) =>
          Exit.isSuccess(exit) && Result.isSuccess(exit.value) ? KEPT.REACH_TTL : Duration.zero,
      },
    );

    const installations = yield* Cache.makeWith(installation, {
      capacity: KEPT.CAPACITY,
      requireServicesAt: "lookup",
      timeToLive: (exit) =>
        Exit.isSuccess(exit) && Option.isSome(exit.value) ? KEPT.REACH_TTL : Duration.zero,
    });

    const grants = yield* Cache.makeWith((key: GrantKey) => repositoriesOf(key.installationId), {
      capacity: KEPT.CAPACITY,
      requireServicesAt: "lookup",
      timeToLive: (exit) => (Exit.isSuccess(exit) ? KEPT.GRANT_TTL : Duration.zero),
    });

    const standingReach = (key: ReachKey) =>
      Effect.gen(function* () {
        const kept = yield* Cache.get(reaches, key);

        if (Result.isFailure(kept)) return kept;
        const linked = yield* installationsOfWorkspace(key.organizationId);
        const running = linked.filter((one) => one.status === GITHUB_INSTALLATION_STATUS.ACTIVE);
        const [owner = ""] = key.fullName.split("/");
        const reached = kept.success;

        const checked = isChecked(checkedIn(linked), reached.repository);

        const stands =
          reached.access === GITHUB_ACCESS.TOKEN
            ? !checked || !running.some((one) => sameName(one.accountLogin, owner))
            : checked && running.some((one) => one.installationId === reached.installation.id);

        if (stands) return kept;
        yield* Cache.invalidate(reaches, key);

        return yield* Cache.get(reaches, key);
      });

    const memberReadToken = (member: string) =>
      Effect.map(
        onMemberTokens(memberToken(member)),
        Option.map(
          (held): HeldToken => ({
            bearer: { client: held.client, token: held.token },
            access: {
              kind: GITHUB_ACCESS.TOKEN,
              githubLogin: held.githubLogin,
              githubUserId: held.githubUserId,
              markInvalid: held.markInvalid,
            },
          }),
        ),
      );

    const memberRepositoryToken = (reached: ReachedOnToken) =>
      Effect.map(
        memberReadToken(reached.member),
        Option.map((held): GitHubRepositoryToken => ({ repository: reached.repository, ...held })),
      );

    const repositoryToken = (
      organizationId: string,
      fullName: string,
      member: string | undefined,
      permissionsOn: (installation: GitHubInstallation) => InstallationTokenPermissions | undefined,
      lifetime: Duration.Duration = TOKEN_LIFE.READ,
    ) =>
      Effect.gen(function* () {
        const reached = yield* standingReach(new ReachKey({ organizationId, fullName, member }));

        if (Result.isFailure(reached)) return Option.none<GitHubRepositoryToken>();

        if (reached.success.access === GITHUB_ACCESS.TOKEN) {
          return yield* memberRepositoryToken(reached.success);
        }

        const { installation: on, repository } = reached.success;
        const permissions = permissionsOn(on);

        if (permissions === undefined) return Option.none<GitHubRepositoryToken>();

        const bearer = yield* mint(
          on.id,
          { repositories: [repository.name], permissions },
          lifetime,
        );

        return Option.some<GitHubRepositoryToken>({
          repository,
          bearer,
          access: { kind: GITHUB_ACCESS.APP },
        });
      });

    const setReach = <R>(
      fullNames: readonly string[],
      reachOf: (fullName: string) => Effect.Effect<ReachResult, GitHubWorkspaceReadFailure, R>,
    ) =>
      Effect.gen(function* () {
        type SetReach = Result.Result<readonly ReachedThroughApp[], RepositorySetUnreached>;

        const reached: ReachedThroughApp[] = [];

        for (const fullName of fullNames) {
          const one = yield* reachOf(fullName);

          if (Result.isFailure(one)) {
            const unreached: SetReach = Result.fail({
              why: REPOSITORY_SET_UNREACHED.UNREACHED,
              unreached: one.failure,
            });

            return unreached;
          }

          const onApp = one.success;
          const [first] = reached;

          if (onApp.access === GITHUB_ACCESS.TOKEN) {
            const onToken: SetReach = Result.fail({
              why: REPOSITORY_SET_UNREACHED.TOKEN,
              repository: fullName,
            });

            return onToken;
          }

          if (first !== undefined && first.installation.id !== onApp.installation.id) {
            const elsewhere: SetReach = Result.fail({
              why: REPOSITORY_SET_UNREACHED.OTHER_INSTALLATION,
              repository: fullName,
            });

            return elsewhere;
          }

          reached.push(onApp);
        }

        const together: SetReach = Result.succeed(reached);

        return together;
      });

    const repositoriesToken = (
      organizationId: string,
      fullNames: readonly string[],
      member: string | undefined,
      grant: TokenGrant,
    ) =>
      Effect.gen(function* () {
        const reached = yield* setReach(fullNames, (fullName) =>
          standingReach(new ReachKey({ organizationId, fullName, member })),
        );

        if (Result.isFailure(reached)) return Result.fail(reached.failure);
        const [first] = reached.success;

        if (first === undefined) return yield* Effect.die("a set of repositories names none");
        const on = first.installation;

        const minted = yield* mint(
          on.id,
          {
            repositories: reached.success.map((one) => one.repository.name),
            permissions: grant.permissionsOn(on),
          },
          grant.lifetime,
        );

        const token: GitHubRepositoriesToken = {
          repositories: reached.success.map((one) => one.repository),
          bearer: minted,
          access: { kind: GITHUB_ACCESS.APP },
        };

        return Result.succeed(token);
      });

    const workspaceToken = (organizationId: string, grant: TokenGrant, owner?: string) =>
      Effect.gen(function* () {
        const linked = yield* installationsOfWorkspace(organizationId);
        const running = linked.filter((one) => one.status === GITHUB_INSTALLATION_STATUS.ACTIVE);

        const first =
          (owner === undefined
            ? undefined
            : running.find((one) => sameName(one.accountLogin, owner))) ?? running[0];

        if (first === undefined) return Option.none();
        const kept = yield* Cache.get(installations, first.installationId);

        if (Option.isNone(kept) || kept.value.suspended) return Option.none();
        const on = kept.value;

        if (carriesUnchecked(linked, on)) {
          yield* grantedRepositoriesOf(organizationId, linked, on);
        }

        const checkedIds = yield* checkedAppRepositoryIds(organizationId);

        const grantKey = new GrantKey({
          installationId: on.id,
          checked: [...checkedIds].toSorted((left, right) => left - right).join(),
        });

        const granted = yield* Cache.get(grants, grantKey);

        const checked = granted
          .filter((one) => isChecked(checkedIds, one))
          .toSorted((left, right) => right.updatedAt - left.updatedAt);

        if (checked.length === 0) return Option.none();
        const nameable = checked.length <= TOKEN_REPOSITORIES_MAX;
        const every = checked.length === granted.length;

        if (!every && !nameable) {
          yield* Effect.logWarning(
            `a workspace token names ${TOKEN_REPOSITORIES_MAX} of ${checked.length} checked repositories`,
          );
        }

        const repositories =
          every && !nameable
            ? undefined
            : checked.slice(0, TOKEN_REPOSITORIES_MAX).map((one) => one.name);

        const bearer = yield* mint(
          on.id,
          {
            ...(repositories === undefined ? undefined : { repositories }),
            permissions: grant.permissionsOn(on),
          },
          grant.lifetime,
        ).pipe(Effect.tapError(() => Cache.invalidate(grants, grantKey)));

        return Option.some({ bearer, account: on.accountLogin });
      });

    const service: GitHubAppService = {
      installUrl: Effect.map(ready, (app) => `${GITHUB_APPS}/${app.slug}/installations/new`),
      botLogin: Effect.map(ready, (app) => `${app.slug}${BOT_LOGIN_SUFFIX}`),
      appJwt,
      installation,
      authorizeUrl: (request) =>
        Effect.gen(function* () {
          const app = yield* ready;

          const challenge = yield* Effect.promise(() =>
            generateCodeChallenge(request.codeVerifier),
          );

          const url = new URL(GITHUB_AUTHORIZE_ENDPOINT);
          url.searchParams.set("client_id", app.clientId);
          url.searchParams.set("redirect_uri", request.redirectUri);
          url.searchParams.set("state", request.state);
          url.searchParams.set("code_challenge", challenge);
          url.searchParams.set("code_challenge_method", PKCE_METHOD);

          return url.toString();
        }),
      authorizedInstallations: (returned, installer) =>
        Effect.gen(function* () {
          const app = yield* ready;
          const exchanged = yield* exchangeCode(app, returned);

          if (Option.isNone(exchanged)) return Option.none();
          const tokens = exchanged.value;
          const token = Redacted.make(tokens.access_token);
          const installerBearer = yield* memberBearer(token);
          const installations = yield* installationsOnToken(installerBearer.client);

          const kept =
            Option.isSome(installer) && "refresh_token" in tokens
              ? yield* keepInstallerTokens(app, installerBearer.client, installer.value, tokens)
              : false;

          if (!kept) yield* revokeAuthorization(app, token, AUTHORIZATION_PART.TOKEN);

          return Option.some(installations);
        }),
      workspaceRepositories: (organizationId) =>
        Effect.gen(function* () {
          const listed = yield* workspaceListing(organizationId);

          if (Option.isNone(listed)) return Option.none<readonly GitHubRepository[]>();
          const checked = yield* checkedAppRepositoryIds(organizationId);

          return Option.some(listed.value.repositories.filter((one) => isChecked(checked, one)));
        }),
      workspaceListing,
      memberRepositories: (member) =>
        Effect.map(
          onMemberTokens(memberRepositories(member)),
          Option.map((all) => all.map(repositoryOf)),
        ),
      memberRepositoryReadable: (member, fullName) =>
        onMemberTokens(memberRepositoryReadable(member, fullName)),
      repositoryReach: (organizationId, fullName, member) =>
        Effect.map(
          reach(organizationId, fullName, member),
          Result.map((reached) => ({ repository: reached.repository, access: reached.access })),
        ),
      repositoryReadToken: (organizationId, fullName, member) =>
        repositoryToken(
          organizationId,
          fullName,
          member,
          () => INSTALLATION_TOKEN_PERMISSIONS.READ,
        ),
      repositoryPullRequestToken: (organizationId, fullName, member) =>
        repositoryToken(organizationId, fullName, member, (on) =>
          on.ciReadable
            ? INSTALLATION_TOKEN_PERMISSIONS.PULL_REQUESTS_READING_CI
            : INSTALLATION_TOKEN_PERMISSIONS.PULL_REQUESTS,
        ),
      repositoryIssueToken: (organizationId, fullName, member) =>
        repositoryToken(organizationId, fullName, member, (on) =>
          on.issuesReadable ? INSTALLATION_TOKEN_PERMISSIONS.ISSUES : undefined,
        ),
      repositoryWriteToken: (organizationId, fullName, member) =>
        repositoryToken(organizationId, fullName, member, writePermissionsOn, TOKEN_LIFE.SANDBOX),
      repositoryCommentToken: (organizationId, fullName) =>
        repositoryToken(organizationId, fullName, undefined, (on) =>
          on.issuesWritable
            ? INSTALLATION_TOKEN_PERMISSIONS.COMMENT
            : INSTALLATION_TOKEN_PERMISSIONS.COMMENT_ON_PULL_REQUESTS,
        ),
      repositorySetReach: (organizationId, fullNames, member) =>
        Effect.map(
          setReach(fullNames, (fullName) => reach(organizationId, fullName, member)),
          Result.map((reached) => reached.map((one) => one.repository)),
        ),
      repositoriesWriteToken: (organizationId, fullNames, member) =>
        repositoriesToken(organizationId, fullNames, member, TOKEN_GRANT.WRITE),
      repositoriesReadToken: (organizationId, fullNames, member) =>
        repositoriesToken(organizationId, fullNames, member, TOKEN_GRANT.READ),
      workspaceWriteToken: (organizationId, owner) =>
        workspaceToken(organizationId, TOKEN_GRANT.WRITE, owner),
      workspaceReadToken: (organizationId, owner) =>
        workspaceToken(organizationId, TOKEN_GRANT.READ, owner),
      repositoriesPullRequestTokens: (organizationId, fullNames) =>
        Effect.gen(function* () {
          const byInstallation = new Map<number, ReachedThroughApp[]>();

          for (const fullName of fullNames) {
            const reached = yield* standingReach(
              new ReachKey({ organizationId, fullName, member: undefined }),
            );

            if (Result.isFailure(reached) || reached.success.access !== GITHUB_ACCESS.APP) continue;
            const on = reached.success.installation.id;
            byInstallation.set(on, [...(byInstallation.get(on) ?? []), reached.success]);
          }

          return yield* Effect.forEach([...byInstallation], ([installationId, reached]) =>
            Effect.map(
              mint(
                installationId,
                { permissions: INSTALLATION_TOKEN_PERMISSIONS.PULL_REQUESTS },
                TOKEN_LIFE.READ,
              ),
              (bearer): GitHubRepositoriesToken => ({
                repositories: reached.map((one) => one.repository),
                bearer,
                access: { kind: GITHUB_ACCESS.APP },
              }),
            ),
          );
        }),
      userPusher: (userId, fullName) =>
        Effect.gen(function* () {
          const bearer = yield* userToken(userId);
          const account = yield* githubRead(bearer.client.request("GET /user"), UserSchema);

          const repository = yield* readOptional(
            githubRead(
              bearer.client.request("GET /repos/{owner}/{repo}", repositoryParts(fullName)),
              RepositoryPermissionsSchema,
            ),
          );

          const pushes = Option.isSome(repository) && repository.value.permissions?.push === true;

          return pushes ? Option.some({ user: userOf(account), bearer }) : Option.none();
        }),
      appBot: (bearer) =>
        Effect.gen(function* () {
          const app = yield* ready;

          const bot = yield* githubRead(
            bearer.client.request("GET /users/{username}", {
              username: `${app.slug}${BOT_LOGIN_SUFFIX}`,
            }),
            UserSchema,
          );

          return userOf(bot);
        }),
      checkMemberToken: (token) =>
        Effect.flatMap(githubModule, (module) =>
          Effect.provideService(checkMemberToken(token), GitHub, module),
        ),
      memberBearer,
      tokenUser: (bearer) =>
        Effect.map(githubRead(bearer.client.request("GET /user"), UserSchema), userOf),
      userToken,
      revokeUserGrant: (token) =>
        Effect.flatMap(ready, (app) => revokeAuthorization(app, token, AUTHORIZATION_PART.GRANT)),
    };

    return service;
  });
}

export const githubAppFromEnvironment: Layer.Layer<
  GitHubApp,
  Config.ConfigError,
  HostedEnvironment | GitHubAppNeeds
> = Layer.effect(
  GitHubApp,
  Effect.flatMap(
    Config.all({
      appId: Config.option(Config.String(GITHUB_APP_ENVIRONMENT.APP_ID)),
      slug: Config.option(Config.String(GITHUB_APP_ENVIRONMENT.SLUG)),
      clientId: Config.option(Config.String(GITHUB_APP_ENVIRONMENT.CLIENT_ID)),
      clientSecret: Config.option(Config.Redacted(GITHUB_APP_ENVIRONMENT.CLIENT_SECRET)),
      privateKey: Config.option(Config.Redacted(GITHUB_APP_ENVIRONMENT.PRIVATE_KEY)),
      sessionSecret: Config.option(Config.Redacted(AUTH_SECRET_ENVIRONMENT.SESSION_SECRET)),
    }),
    (read) => {
      const values = {
        appId: present(read.appId),
        slug: present(read.slug),
        clientId: present(read.clientId),
        clientSecret: presentSecret(read.clientSecret),
        privateKey: presentSecret(read.privateKey),
        sessionSecret: presentSecret(read.sessionSecret),
      };

      const missing = [
        [GITHUB_APP_ENVIRONMENT.APP_ID, values.appId],
        [GITHUB_APP_ENVIRONMENT.SLUG, values.slug],
        [GITHUB_APP_ENVIRONMENT.CLIENT_ID, values.clientId],
        [GITHUB_APP_ENVIRONMENT.CLIENT_SECRET, values.clientSecret],
        [GITHUB_APP_ENVIRONMENT.PRIVATE_KEY, values.privateKey],
        [AUTH_SECRET_ENVIRONMENT.SESSION_SECRET, values.sessionSecret],
      ].flatMap(([name, value]) => (value === undefined ? [String(name)] : []));

      const settings =
        values.appId !== undefined &&
        values.slug !== undefined &&
        values.clientId !== undefined &&
        values.clientSecret !== undefined &&
        values.privateKey !== undefined &&
        values.sessionSecret !== undefined
          ? {
              appId: values.appId,
              slug: values.slug,
              clientId: values.clientId,
              clientSecret: values.clientSecret,
              privateKey: values.privateKey,
              sessionSecret: values.sessionSecret,
            }
          : undefined;

      return Effect.flatMap(HostedEnvironment, (environment) =>
        githubAppService(settings, missing, environment.providerKeyEncryptionKeys),
      );
    },
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);
