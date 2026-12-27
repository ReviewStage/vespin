import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent, WithHomeRepository } from "@repo/database/models/agent-store";
import {
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestRefusal,
  type PullRequestWriteAnswer,
} from "@repo/features/pull-request-write-wire";
import { Effect, Match } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { GitHubApp, type GitHubBearer } from "../github/github-app.js";
import {
  GITHUB_READ_FAILURE_TAGS,
  logGitHubReadFailure,
  logWorkspaceReadFailure,
} from "../github/github-refusal.js";
import type { GitHubWriteFailure } from "../github/pull-request-writes.js";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";
import { agentPullRequestReach } from "./coder-host/published.js";

export interface MemberPullRequest {
  readonly repository: string;
  readonly number: number;
  readonly bearer: GitHubBearer;
}

export type MemberWritten<A> =
  | { readonly outcome: typeof PULL_REQUEST_WRITE_OUTCOME.DONE; readonly value: A }
  | { readonly outcome: typeof PULL_REQUEST_WRITE_OUTCOME.SIGN_IN_REQUIRED }
  | {
      readonly outcome: typeof PULL_REQUEST_WRITE_OUTCOME.REFUSED;
      readonly words: string;
      readonly reason?: PullRequestRefusal;
    };

type WriteServices = DatabaseServices | HttpClient.HttpClient | GitHubApp;

const SIGN_IN_REQUIRED = { outcome: PULL_REQUEST_WRITE_OUTCOME.SIGN_IN_REQUIRED } as const;

const reached = (userId: string, agent: WithHomeRepository<Agent>) =>
  agentPullRequestReach(userId, agent).pipe(
    Effect.asVoid,
    Effect.catchTag(
      "RepositoryNotReachable",
      () => Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE),
      (failure) =>
        Effect.andThen(logWorkspaceReadFailure(failure), Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)),
    ),
  );

const memberToken = (userId: string) =>
  Effect.gen(function* () {
    const app = yield* GitHubApp;

    return yield* app.userToken(userId);
  }).pipe(
    Effect.map((bearer): GitHubBearer | undefined => bearer),
    Effect.catchTag("GitHubSignInRequired", () => Effect.succeed(undefined)),
    Effect.catchTag(
      GITHUB_READ_FAILURE_TAGS,
      (failure) =>
        Effect.andThen(logGitHubReadFailure(failure), Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)),
      (failure) =>
        Effect.andThen(logWorkspaceReadFailure(failure), Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)),
    ),
  );

export const memberReadToken = (
  userId: string,
): Effect.Effect<GitHubBearer | undefined, never, WriteServices> =>
  memberToken(userId).pipe(Effect.catch(() => Effect.succeed(undefined)));

function writtenOf<A>(failure: GitHubWriteFailure): Effect.Effect<MemberWritten<A>, HostedRefusal> {
  return Match.valueTags(failure, {
    GitHubTokenRefused: (): Effect.Effect<MemberWritten<A>, HostedRefusal> =>
      Effect.succeed(SIGN_IN_REQUIRED),
    GitHubWriteRefused: (refused): Effect.Effect<MemberWritten<A>, HostedRefusal> =>
      Effect.succeed({
        outcome: PULL_REQUEST_WRITE_OUTCOME.REFUSED,
        words: refused.words,
        ...(refused.reason === undefined ? undefined : { reason: refused.reason }),
      }),
    GitHubUnavailable: (unavailable): Effect.Effect<MemberWritten<A>, HostedRefusal> =>
      Effect.andThen(logGitHubReadFailure(unavailable), Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)),
    GitHubUnreadable: (unreadable): Effect.Effect<MemberWritten<A>, HostedRefusal> =>
      Effect.andThen(logGitHubReadFailure(unreadable), Effect.fail(HOSTED_REFUSAL.UNAVAILABLE)),
  });
}

export type MemberWrite<A> = (
  pullRequest: MemberPullRequest,
) => Effect.Effect<A, GitHubWriteFailure>;

export const memberWriteOnReached = <A>(
  userId: string,
  pullRequest: Omit<MemberPullRequest, "bearer">,
  write: MemberWrite<A>,
): Effect.Effect<MemberWritten<A>, HostedRefusal, WriteServices> =>
  Effect.gen(function* () {
    const bearer = yield* memberToken(userId);

    if (bearer === undefined) return SIGN_IN_REQUIRED;

    return yield* write({ ...pullRequest, bearer }).pipe(
      Effect.map(
        (value): MemberWritten<A> => ({ outcome: PULL_REQUEST_WRITE_OUTCOME.DONE, value }),
      ),
      Effect.catch(writtenOf<A>),
    );
  });

export const memberPullRequestWrite = <A>(
  userId: string,
  agent: WithHomeRepository<Agent>,
  number: number,
  write: MemberWrite<A>,
): Effect.Effect<MemberWritten<A>, HostedRefusal, WriteServices> =>
  Effect.andThen(
    reached(userId, agent),
    memberWriteOnReached(userId, { repository: agent.homeRepository, number }, write),
  );

export function writeAnswerOf<A>(written: MemberWritten<A>): PullRequestWriteAnswer {
  return written.outcome === PULL_REQUEST_WRITE_OUTCOME.DONE
    ? { outcome: PULL_REQUEST_WRITE_OUTCOME.DONE }
    : written;
}
