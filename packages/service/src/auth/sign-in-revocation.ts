import { Database, type DatabaseServices } from "@repo/database/core/query";
import { InstantColumnSchema } from "@repo/database/models/columns";
import { account } from "@repo/database/schemas/auth";
import { valueKind } from "@repo/wire";
import { symmetricDecrypt } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import {
  Clock,
  Config,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Predicate,
  Redacted,
  Schema,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { SqlSchema } from "effect/sql";
import { text } from "../core.js";
import { GITHUB_PROVIDER_ID, GitHubApp, type GitHubAppService } from "../github/github-app.js";
import { AUTH_SECRET_ENVIRONMENT } from "./auth-deployment.js";

const SIGN_IN_PROVIDER = { GOOGLE: "google", GITHUB: GITHUB_PROVIDER_ID } as const;

type SignInProvider = (typeof SIGN_IN_PROVIDER)[keyof typeof SIGN_IN_PROVIDER];

const SIGN_IN_PROVIDER_NAME = {
  [SIGN_IN_PROVIDER.GOOGLE]: "Google",
  [SIGN_IN_PROVIDER.GITHUB]: "GitHub",
} as const satisfies Record<SignInProvider, string>;

const PROVIDER_DEADLINE = Duration.seconds(5);

const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";

const GOOGLE_REVOKED_STATUS = 200;

const GITHUB_SIGN_IN_REQUIRED_TAG = "GitHubSignInRequired";

export interface SignInGrant {
  readonly provider: SignInProvider;
  readonly token: Redacted.Redacted;
}

class SignInRevokeRefused extends Data.TaggedError("SignInRevokeRefused")<{
  readonly status: number | undefined;
}> {
  override get message(): string {
    return this.status === undefined
      ? "The provider could not be reached"
      : `The provider answered ${this.status}`;
  }
}

const GoogleRowSchema = Schema.Struct({
  accessToken: Schema.NullOr(Schema.String),
  refreshToken: Schema.NullOr(Schema.String),
  accessTokenExpiresAt: Schema.NullOr(InstantColumnSchema),
});

type GoogleRow = typeof GoogleRowSchema.Type;

const readGoogleRows = SqlSchema.findAll({
  Request: Schema.String,
  Result: GoogleRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({
          accessToken: account.accessToken,
          refreshToken: account.refreshToken,
          accessTokenExpiresAt: account.accessTokenExpiresAt,
        })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, SIGN_IN_PROVIDER.GOOGLE))),
    ),
});

function sealedGoogleToken(row: GoogleRow, now: number): string | undefined {
  if (row.refreshToken !== null) return row.refreshToken;

  if (row.accessToken === null) return undefined;

  if (row.accessTokenExpiresAt !== null && row.accessTokenExpiresAt.getTime() <= now) {
    return undefined;
  }

  return row.accessToken;
}

function unsealed(
  sealed: string,
  secret: Redacted.Redacted,
): Effect.Effect<Option.Option<Redacted.Redacted>> {
  return Effect.tryPromise(() =>
    symmetricDecrypt({ key: Redacted.value(secret), data: sealed }),
  ).pipe(
    Effect.map((token) => Option.some(Redacted.make(token))),
    Effect.orElseSucceed(() => Option.none()),
  );
}

const revokeAtGoogle = /* @__PURE__ */ Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(GOOGLE_REVOKE_ENDPOINT).pipe(
    HttpClientRequest.bodyUrlParams({ token: Redacted.value(token) }),
  );

  const status = yield* client.execute(request).pipe(
    Effect.map((response) => response.status),
    Effect.scoped,
    Effect.mapError(() => new SignInRevokeRefused({ status: undefined })),
  );

  if (status !== GOOGLE_REVOKED_STATUS) return yield* new SignInRevokeRefused({ status });
});

function defectKind(cause: unknown): string {
  return Predicate.isObjectOrArray(cause) ? cause.constructor.name : valueKind(cause);
}

function bestEffort<A, E extends { readonly message: string }, R>(
  provider: SignInProvider,
  step: Effect.Effect<A, E, R>,
  fallback: A,
): Effect.Effect<A, never, R> {
  const warning = `${SIGN_IN_PROVIDER_NAME[provider]} could not revoke a deleted account's sign-in`;

  return step.pipe(
    Effect.timeout(PROVIDER_DEADLINE),
    Effect.catch((failure) => Effect.as(Effect.logWarning(warning, failure.message), fallback)),
    Effect.catchDefect((defect) =>
      Effect.as(Effect.logWarning(warning, defectKind(defect)), fallback),
    ),
  );
}

export interface SignInRevocationService {
  readonly grantsOf: (
    userId: string,
  ) => Effect.Effect<readonly SignInGrant[], never, HttpClient.HttpClient | DatabaseServices>;
  readonly revoke: (
    grants: readonly SignInGrant[],
  ) => Effect.Effect<void, never, HttpClient.HttpClient>;
}

function signInRevocation(
  sessionSecret: Redacted.Redacted | undefined,
  github: GitHubAppService,
): SignInRevocationService {
  const githubGrants = (userId: string) =>
    github.userToken(userId).pipe(
      Effect.map((bearer): readonly SignInGrant[] => [
        { provider: SIGN_IN_PROVIDER.GITHUB, token: bearer.token },
      ]),
      Effect.catchTag(GITHUB_SIGN_IN_REQUIRED_TAG, () => Effect.succeed([])),
    );

  const googleGrants = (userId: string) =>
    Effect.gen(function* () {
      if (sessionSecret === undefined) return [];
      const now = yield* Clock.currentTimeMillis;
      const rows = yield* readGoogleRows(userId);
      const grants: SignInGrant[] = [];

      for (const row of rows) {
        const sealed = sealedGoogleToken(row, now);

        if (sealed === undefined) continue;
        const token = yield* unsealed(sealed, sessionSecret);

        if (Option.isSome(token))
          grants.push({ provider: SIGN_IN_PROVIDER.GOOGLE, token: token.value });
      }

      return grants;
    });

  const revokers: Record<
    SignInProvider,
    (
      token: Redacted.Redacted,
    ) => Effect.Effect<void, { readonly message: string }, HttpClient.HttpClient>
  > = {
    [SIGN_IN_PROVIDER.GOOGLE]: revokeAtGoogle,
    [SIGN_IN_PROVIDER.GITHUB]: github.revokeUserGrant,
  };

  return {
    grantsOf: (userId) =>
      Effect.map(
        Effect.all(
          [
            bestEffort(SIGN_IN_PROVIDER.GITHUB, githubGrants(userId), []),
            bestEffort(SIGN_IN_PROVIDER.GOOGLE, googleGrants(userId), []),
          ],
          { concurrency: "unbounded" },
        ),
        (byProvider) => byProvider.flat(),
      ),
    revoke: (grants) =>
      Effect.forEach(
        grants,
        (grant) => bestEffort(grant.provider, revokers[grant.provider](grant.token), undefined),
        { concurrency: "unbounded", discard: true },
      ),
  };
}

export class SignInRevocation extends Context.Service<SignInRevocation, SignInRevocationService>()(
  "SignInRevocation",
) {
  static layer(
    sessionSecret: Redacted.Redacted | undefined,
  ): Layer.Layer<SignInRevocation, never, GitHubApp> {
    return Layer.effect(
      SignInRevocation,
      Effect.map(Effect.service(GitHubApp), (github) => signInRevocation(sessionSecret, github)),
    );
  }
}

export const signInRevocationFromEnvironment: Layer.Layer<
  SignInRevocation,
  Config.ConfigError,
  GitHubApp
> = Layer.unwrap(
  Effect.map(Config.option(Config.Redacted(AUTH_SECRET_ENVIRONMENT.SESSION_SECRET)), (read) => {
    const named = text(Option.getOrUndefined(Option.map(read, Redacted.value)));

    return SignInRevocation.layer(named === undefined ? undefined : Redacted.make(named));
  }),
);
