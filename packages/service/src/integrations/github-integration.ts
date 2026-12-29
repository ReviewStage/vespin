import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { fillGitHubLogin, githubConnection } from "@repo/database/models/github-connection-store";
import {
  type GitHubSignInStanding,
  INTEGRATION_STATUS,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { Effect, Predicate, Result } from "effect";
import type { HttpClient } from "effect/http";
import { GitHubApp, type GitHubUserReadFailure } from "../github/github-app.js";
import { type HostedRefusal, hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { IntegrationToken } from "./integration-connect.js";

export const GITHUB_GRANT_REFUSAL = {
  NOT_CONFIGURED: "not-configured",
  SIGN_IN_REQUIRED: "sign-in-required",
  UNREACHABLE: "unreachable",
} as const;

export type GitHubGrantRefusal = (typeof GITHUB_GRANT_REFUSAL)[keyof typeof GITHUB_GRANT_REFUSAL];

const STATUS_OF_REFUSAL = {
  [GITHUB_GRANT_REFUSAL.NOT_CONFIGURED]: INTEGRATION_STATUS.UNAVAILABLE,
  [GITHUB_GRANT_REFUSAL.SIGN_IN_REQUIRED]: INTEGRATION_STATUS.DISCONNECTED,
  [GITHUB_GRANT_REFUSAL.UNREACHABLE]: INTEGRATION_STATUS.CONNECTED,
} as const satisfies Record<GitHubGrantRefusal, IntegrationStatus>;

function refusalOf(failure: GitHubUserReadFailure): GitHubGrantRefusal {
  if (Predicate.isTagged(failure, "GitHubAppNotConfigured"))
    return GITHUB_GRANT_REFUSAL.NOT_CONFIGURED;

  if (Predicate.isTagged(failure, "GitHubSignInRequired"))
    return GITHUB_GRANT_REFUSAL.SIGN_IN_REQUIRED;

  return GITHUB_GRANT_REFUSAL.UNREACHABLE;
}

export const githubSignInGrant = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
): Effect.fn.Return<
  Result.Result<IntegrationToken, GitHubGrantRefusal>,
  never,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const read = yield* Effect.result((yield* GitHubApp).userToken(userId));

  if (Result.isFailure(read)) return Result.fail(refusalOf(read.failure));

  return Result.succeed({ token: read.success.token });
});

export function githubIntegrationStatus(
  userId: string,
): Effect.Effect<IntegrationStatus, never, GitHubApp | HttpClient.HttpClient | DatabaseServices> {
  return Effect.map(githubSignInGrant(userId), (grant) =>
    Result.isSuccess(grant) ? INTEGRATION_STATUS.CONNECTED : STATUS_OF_REFUSAL[grant.failure],
  );
}

export function githubSignInStanding(
  db: MemberDatabase,
  settles: boolean,
): Effect.Effect<
  GitHubSignInStanding,
  HostedRefusal,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  return Effect.gen(function* () {
    const status = yield* githubIntegrationStatus(db.userId);

    if (status !== INTEGRATION_STATUS.CONNECTED) return { status };
    const stored = (yield* hostedStoreOrUnavailable(githubConnection(db))).login;
    const login = stored ?? (settles ? yield* filledLogin(db) : undefined);

    return login === undefined ? { status } : { status, login };
  });
}

const filledLogin = /* @__PURE__ */ Effect.fnUntraced(function* (db: MemberDatabase) {
  const app = yield* GitHubApp;

  const read = yield* Effect.result(Effect.flatMap(app.userToken(db.userId), app.tokenUser));

  if (Result.isFailure(read)) {
    yield* Effect.logWarning(`a member's GitHub login was not read: ${read.failure._tag}`);

    return undefined;
  }

  const { id, login } = read.success;
  yield* hostedStoreOrUnavailable(fillGitHubLogin(db, String(id), login));

  return login;
});

export const githubOffered: Effect.Effect<boolean, never, GitHubApp> = Effect.gen(function* () {
  return yield* Effect.isSuccess((yield* GitHubApp).installUrl);
});
