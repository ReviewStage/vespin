import type { GitHubFailure } from "@repo/github";
import { Effect, Match } from "effect";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import type { GitHubReadFailure, GitHubWorkspaceReadFailure } from "./github-app.js";

export const GITHUB_API_FAILURE_TAGS = [
  "GitHubUnavailable",
  "GitHubRateLimited",
  "GitHubNotFound",
  "GitHubForbidden",
  "GitHubUnauthorized",
  "GitHubRejected",
  "GitHubUnreadable",
] as const satisfies ReadonlyArray<GitHubFailure["_tag"]>;

export const GITHUB_READ_FAILURE_TAGS = [
  "GitHubAppNotConfigured",
  ...GITHUB_API_FAILURE_TAGS,
] as const satisfies ReadonlyArray<GitHubReadFailure["_tag"]>;

const UNANSWERED_TAGS: ReadonlySet<string> = new Set(
  GITHUB_READ_FAILURE_TAGS.filter((tag) => tag !== "GitHubAppNotConfigured"),
);

export function logGitHubReadFailure(failure: GitHubReadFailure): Effect.Effect<void> {
  return Effect.logWarning(`GitHub App read failed: ${failure.message}`);
}

export function logWorkspaceReadFailure(failure: GitHubWorkspaceReadFailure): Effect.Effect<void> {
  return Match.value(failure).pipe(
    Match.tag(...GITHUB_READ_FAILURE_TAGS, logGitHubReadFailure),
    Match.tag("GitHubMemberTokensUnavailable", (unavailable) =>
      Effect.logWarning(`Hosted store unavailable: ${unavailable.message}`),
    ),
    Match.orElse(logStoreFailure),
  );
}

export function githubReadOrRefusal<A, R>(
  effect: Effect.Effect<A, GitHubWorkspaceReadFailure, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return effect.pipe(
    Effect.tapError(logWorkspaceReadFailure),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );
}

export function githubReachOrRefusal<A, R>(
  effect: Effect.Effect<A, GitHubWorkspaceReadFailure, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return effect.pipe(
    Effect.tapError(logWorkspaceReadFailure),
    Effect.mapError((failure) =>
      UNANSWERED_TAGS.has(failure._tag)
        ? HOSTED_REFUSAL.GITHUB_UNANSWERED
        : HOSTED_REFUSAL.UNAVAILABLE,
    ),
  );
}
