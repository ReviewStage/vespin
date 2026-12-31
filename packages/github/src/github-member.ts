import { GITHUB_SSO_URL_PATTERN, repositoryParts } from "@repo/wire";
import { Context, Effect, Option, Predicate, Redacted, Result, Schema } from "effect";
import { GitHub } from "./github.js";
import { type GitHubFailure, GitHubUnreadable } from "./github-failure.js";

const TOKEN_PREFIX = { CLASSIC: "ghp_", FINE_GRAINED: "github_pat_" } as const;

const REQUIRED_SCOPE = "repo";

const TOKEN_HEADER = {
  SCOPES: "x-oauth-scopes",
  EXPIRATION: "github-authentication-token-expiration",
} as const;

const MEMBER_REPOSITORIES_QUERY = {
  affiliation: "owner,collaborator,organization_member",
  sort: "updated",
  per_page: 100,
} as const;

const MEMBER_REPOSITORIES_MAX_PAGES = 5;

const MemberRepositorySchema = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  full_name: Schema.String,
  owner: Schema.Struct({ login: Schema.String }),
  private: Schema.Boolean,
  default_branch: Schema.String,
  updated_at: Schema.NullOr(Schema.DateFromString),
  permissions: Schema.optional(Schema.Struct({ push: Schema.Boolean })),
});

export type MemberRepositoryRecord = typeof MemberRepositorySchema.Type;

const UserSchema = Schema.Struct({ id: Schema.Number, login: Schema.String });

export const MEMBER_TOKEN_ABSENCE = {
  NONE: "none",
  INVALID: "invalid",
  UNREADABLE: "unreadable",
} as const;

export type MemberTokenAbsence = (typeof MEMBER_TOKEN_ABSENCE)[keyof typeof MEMBER_TOKEN_ABSENCE];

export class GitHubMemberTokensUnavailable extends Schema.TaggedError<GitHubMemberTokensUnavailable>()(
  "GitHubMemberTokensUnavailable",
  { cause: Schema.Unknown },
) {
  override get message(): string {
    return "a member's GitHub token could not be read";
  }
}

export interface GitHubMemberToken {
  readonly token: Redacted.Redacted<string>;
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly markInvalid: Effect.Effect<void, GitHubMemberTokensUnavailable>;
}

export class GitHubMemberTokens extends Context.Service<
  GitHubMemberTokens,
  {
    readonly token: (
      member: string,
    ) => Effect.Effect<
      Result.Result<GitHubMemberToken, MemberTokenAbsence>,
      GitHubMemberTokensUnavailable
    >;
  }
>()("@repo/github/GitHubMemberTokens") {}

export const MEMBER_TOKEN_UNREACHED = {
  NO_TOKEN: "no-token",
  TOKEN_INVALID: "token-invalid",
  TOKEN_NO_ACCESS: "token-no-access",
  TOKEN_CANNOT_PUSH: "token-cannot-push",
  TOKEN_SSO: "token-sso",
} as const;

export type MemberTokenUnreached =
  | {
      readonly reason:
        | typeof MEMBER_TOKEN_UNREACHED.NO_TOKEN
        | typeof MEMBER_TOKEN_UNREACHED.TOKEN_INVALID
        | typeof MEMBER_TOKEN_UNREACHED.TOKEN_NO_ACCESS;
    }
  | {
      readonly reason: typeof MEMBER_TOKEN_UNREACHED.TOKEN_CANNOT_PUSH;
      readonly record: MemberRepositoryRecord;
    }
  | { readonly reason: typeof MEMBER_TOKEN_UNREACHED.TOKEN_SSO; readonly authorizeUrl: string };

export const REACHED_BY = {
  INSTALLATION: "installation",
  MEMBER_TOKEN: "member-token",
} as const;

export type GitHubReach<A, U> =
  | { readonly by: typeof REACHED_BY.INSTALLATION; readonly answer: Result.Result<A, U> }
  | {
      readonly by: typeof REACHED_BY.MEMBER_TOKEN;
      readonly member: string;
      readonly answer: Result.Result<MemberRepositoryRecord, MemberTokenUnreached>;
    };

const MEMBER_TOKEN_REFUSAL = {
  FINE_GRAINED: "fine_grained",
  INVALID: "invalid",
  NO_REPO_SCOPE: "no_repo_scope",
  UNREACHABLE: "unreachable",
} as const;

export type MemberTokenRefusal = (typeof MEMBER_TOKEN_REFUSAL)[keyof typeof MEMBER_TOKEN_REFUSAL];

export interface CheckedMemberToken {
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly expiresAt: Date | null;
}

function ssoAuthorizeUrl(header: string | undefined): string | undefined {
  const url = header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("url="))
    ?.slice("url=".length);

  return url !== undefined && GITHUB_SSO_URL_PATTERN.test(url) ? url : undefined;
}

function expiryOf(header: string | undefined): Date | null {
  const parsed = header === undefined ? Number.NaN : Date.parse(header);

  return Number.isNaN(parsed) ? null : new Date(parsed);
}

function readAnswer<A>(
  request: Effect.Effect<{ readonly data: unknown }, GitHubFailure>,
  schema: Schema.Decoder<A>,
): Effect.Effect<A, GitHubFailure> {
  return Effect.flatMap(request, (answer) =>
    Effect.mapError(
      Schema.decodeUnknownEffect(schema)(answer.data),
      (error) => new GitHubUnreadable({ message: error.message }),
    ),
  );
}

type TokenAnswer = Option.Option<Result.Result<MemberRepositoryRecord, MemberTokenUnreached>>;

const heldToken = (member: string) =>
  Effect.gen(function* () {
    const tokens = yield* GitHubMemberTokens;
    const github = yield* GitHub;
    const held = yield* tokens.token(member);

    return Result.map(held, (token) => ({ ...token, client: github.asMember(token.token) }));
  });

const reachOnToken = (member: string, fullName: string) =>
  Effect.gen(function* () {
    const untried: TokenAnswer = Option.none();

    const unreached = (reason: MemberTokenUnreached): TokenAnswer =>
      Option.some(Result.fail(reason));

    const held = yield* heldToken(member);

    if (Result.isFailure(held)) {
      if (held.failure === MEMBER_TOKEN_ABSENCE.NONE) return untried;

      return unreached({
        reason:
          held.failure === MEMBER_TOKEN_ABSENCE.INVALID
            ? MEMBER_TOKEN_UNREACHED.TOKEN_INVALID
            : MEMBER_TOKEN_UNREACHED.NO_TOKEN,
      });
    }

    const read = yield* Effect.result(
      readAnswer(
        held.success.client.request("GET /repos/{owner}/{repo}", repositoryParts(fullName)),
        MemberRepositorySchema,
      ),
    );

    if (Result.isFailure(read)) {
      const refused = read.failure;

      if (Predicate.isTagged(refused, "GitHubUnauthorized")) {
        yield* held.success.markInvalid;

        return unreached({ reason: MEMBER_TOKEN_UNREACHED.TOKEN_INVALID });
      }

      const authorizeUrl = Predicate.isTagged(refused, "GitHubForbidden")
        ? ssoAuthorizeUrl(refused.sso)
        : undefined;

      if (authorizeUrl !== undefined) {
        return unreached({ reason: MEMBER_TOKEN_UNREACHED.TOKEN_SSO, authorizeUrl });
      }

      if (
        Predicate.isTagged(refused, "GitHubNotFound") ||
        Predicate.isTagged(refused, "GitHubForbidden")
      ) {
        return unreached({ reason: MEMBER_TOKEN_UNREACHED.TOKEN_NO_ACCESS });
      }

      return yield* Effect.fail(refused);
    }

    const record = read.success;

    if (record.permissions?.push !== true) {
      return unreached({ reason: MEMBER_TOKEN_UNREACHED.TOKEN_CANNOT_PUSH, record });
    }

    const reached: TokenAnswer = Option.some(Result.succeed(record));

    return reached;
  });

export const reachRepository = <A, U, E, R>(
  fullName: string,
  member: string | undefined,
  throughInstallation: Effect.Effect<Result.Result<A, U>, E, R>,
): Effect.Effect<
  GitHubReach<A, U>,
  E | GitHubFailure | GitHubMemberTokensUnavailable,
  R | GitHub | GitHubMemberTokens
> =>
  Effect.gen(function* () {
    const answer = yield* throughInstallation;

    const stands: GitHubReach<A, U> = { by: REACHED_BY.INSTALLATION, answer };

    if (Result.isSuccess(answer) || member === undefined) return stands;
    const onToken = yield* reachOnToken(member, fullName);

    if (Option.isNone(onToken)) return stands;

    const reached: GitHubReach<A, U> = {
      by: REACHED_BY.MEMBER_TOKEN,
      member,
      answer: onToken.value,
    };

    return reached;
  });

export const memberRepositories = (member: string) =>
  Effect.gen(function* () {
    const held = yield* heldToken(member);

    if (Result.isFailure(held)) return Option.none<ReadonlyArray<MemberRepositoryRecord>>();

    return yield* readAnswer(
      Effect.map(
        held.success.client.paginate("GET /user/repos", MEMBER_REPOSITORIES_QUERY, {
          maxPages: MEMBER_REPOSITORIES_MAX_PAGES,
          enough: (_items, pages) => pages >= MEMBER_REPOSITORIES_MAX_PAGES,
        }),
        (items) => ({ data: items }),
      ),
      Schema.Array(MemberRepositorySchema),
    ).pipe(
      Effect.map((all) => Option.some(all.filter((one) => one.permissions?.push === true))),
      Effect.catchTag("GitHubUnauthorized", () =>
        Effect.as(held.success.markInvalid, Option.none<ReadonlyArray<MemberRepositoryRecord>>()),
      ),
    );
  });

export const memberRepositoryReadable = (member: string, fullName: string) =>
  Effect.gen(function* () {
    const held = yield* heldToken(member);

    if (Result.isFailure(held)) return Option.none<boolean>();

    return yield* held.success.client
      .request("GET /repos/{owner}/{repo}", repositoryParts(fullName))
      .pipe(
        Effect.as(Option.some(true)),
        Effect.catchTags({
          GitHubUnauthorized: () => Effect.as(held.success.markInvalid, Option.none<boolean>()),
          GitHubForbidden: () => Effect.succeed(Option.some(false)),
          GitHubNotFound: () => Effect.succeed(Option.some(false)),
        }),
        Effect.orElseSucceed(() => Option.none<boolean>()),
      );
  });

export const memberToken = (member: string) =>
  Effect.map(heldToken(member), (held) => Result.getSuccess(held));

export function formatRefusal(token: Redacted.Redacted<string>): MemberTokenRefusal | undefined {
  return Redacted.value(token).startsWith(TOKEN_PREFIX.FINE_GRAINED)
    ? MEMBER_TOKEN_REFUSAL.FINE_GRAINED
    : undefined;
}

export const checkMemberToken = (token: Redacted.Redacted<string>) =>
  Effect.gen(function* () {
    const unkept = formatRefusal(token);

    if (unkept !== undefined) return Result.fail<MemberTokenRefusal>(unkept);

    const github = yield* GitHub;
    const answered = yield* Effect.result(github.asMember(token).request("GET /user"));

    if (Result.isFailure(answered)) {
      return Result.fail<MemberTokenRefusal>(
        Predicate.isTagged(answered.failure, "GitHubUnauthorized")
          ? MEMBER_TOKEN_REFUSAL.INVALID
          : MEMBER_TOKEN_REFUSAL.UNREACHABLE,
      );
    }

    const { headers } = answered.success;
    const user = Schema.decodeUnknownOption(UserSchema)(answered.success.data);

    if (Option.isNone(user))
      return Result.fail<MemberTokenRefusal>(MEMBER_TOKEN_REFUSAL.UNREACHABLE);

    const scopes = String(headers[TOKEN_HEADER.SCOPES] ?? "")
      .split(",")
      .map((scope) => scope.trim());

    if (!scopes.includes(REQUIRED_SCOPE)) {
      return Result.fail<MemberTokenRefusal>(MEMBER_TOKEN_REFUSAL.NO_REPO_SCOPE);
    }

    const expiration = headers[TOKEN_HEADER.EXPIRATION];

    return Result.succeed<CheckedMemberToken>({
      githubUserId: String(user.value.id),
      githubLogin: user.value.login,
      expiresAt: expiryOf(expiration === undefined ? undefined : String(expiration)),
    });
  });

export const CLASSIC_TOKEN_PREFIX = TOKEN_PREFIX.CLASSIC;
