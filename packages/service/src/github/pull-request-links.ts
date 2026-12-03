import type { DatabaseServices } from "@repo/database/core/query";
import type { GitHubPullRequestSummary } from "@repo/features";
import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import {
  Cache,
  Clock,
  Context,
  Data,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Result,
} from "effect";
import type { HttpClient } from "effect/http";
import { GitHubApp, type GitHubWorkspaceReadFailure, markRefusedToken } from "./github-app.js";
import { logWorkspaceReadFailure } from "./github-refusal.js";
import { pullRequestQueued } from "./pull-request-merging.js";
import { pullRequestByNumber } from "./pull-requests.js";

const KEPT_LINK = {
  CAPACITY: 2_048,
  ANSWER_TTL: Duration.minutes(1),
  REFUSAL_HOLD: Duration.minutes(3),
  REFUSAL_HOLD_MAX: Duration.minutes(15),
} as const;

type LinkServices = DatabaseServices | GitHubApp | HttpClient.HttpClient;

export class PullRequestLinkKey extends Data.Class<{
  readonly workspaceId: string;
  readonly repository: string;
  readonly member: string;
  readonly number: number;
}> {}

interface KeptRead {
  readonly read: Result.Result<GitHubPullRequestSummary | null, GitHubWorkspaceReadFailure>;
  readonly keptFor: Duration.Duration;
}

function keptFor(
  read: Result.Result<unknown, GitHubWorkspaceReadFailure>,
  now: number,
): Duration.Duration {
  if (Result.isSuccess(read)) return KEPT_LINK.ANSWER_TTL;
  const failure = read.failure;

  if (Predicate.isTagged(failure, "GitHubForbidden")) return KEPT_LINK.REFUSAL_HOLD;

  if (!Predicate.isTagged(failure, "GitHubRateLimited")) return Duration.zero;
  const resetsAt = failure.resetsAt?.getTime();

  if (resetsAt === undefined) return KEPT_LINK.REFUSAL_HOLD;

  return Duration.min(Duration.millis(Math.max(resetsAt - now, 0)), KEPT_LINK.REFUSAL_HOLD_MAX);
}

function answered(kept: KeptRead) {
  return Result.isSuccess(kept.read)
    ? Effect.succeed(kept.read.success)
    : Effect.fail(kept.read.failure);
}

const pullRequestOfLink = /* @__PURE__ */ Effect.fnUntraced(function* (
  key: PullRequestLinkKey,
): Effect.fn.Return<GitHubPullRequestSummary | null, GitHubWorkspaceReadFailure, LinkServices> {
  const app = yield* GitHubApp;

  const reached = yield* app.repositoryPullRequestToken(
    key.workspaceId,
    key.repository,
    key.member,
  );

  if (Option.isNone(reached)) return null;

  const found = yield* pullRequestByNumber(reached.value.bearer, key.repository, key.number).pipe(
    markRefusedToken(reached.value.access),
  );

  if (Option.isNone(found)) return null;
  const pull = found.value;

  const queued =
    pull.state === PULL_REQUEST_STATE.OPEN &&
    (yield* pullRequestQueued(reached.value.bearer, key.repository, key.number).pipe(
      Effect.catch(() => Effect.succeed(false)),
    ));

  return {
    number: pull.number,
    title: pull.title,
    url: pull.url,
    state: pull.state,
    additions: pull.additions,
    deletions: pull.deletions,
    changedFiles: pull.changedFiles,
    headRef: pull.headRef,
    ...(pull.author === undefined ? undefined : { author: pull.author }),
    ...(pull.authorAvatarUrl === undefined ? undefined : { authorAvatarUrl: pull.authorAvatarUrl }),
    ...(pull.authorBot === undefined ? undefined : { authorBot: pull.authorBot }),
    ...(pull.openedAt === undefined ? undefined : { openedAt: pull.openedAt }),
    ...(pull.mergedAt === undefined ? undefined : { mergedAt: pull.mergedAt }),
    ...(pull.closedAt === undefined ? undefined : { closedAt: pull.closedAt }),
    ...(pull.baseRef === undefined ? undefined : { baseRef: pull.baseRef }),
    ...(pull.labels === undefined ? undefined : { labels: pull.labels }),
    ...(pull.comments === undefined ? undefined : { comments: pull.comments }),
    ...(pull.commits === undefined ? undefined : { commits: pull.commits }),
    ...(queued ? { queued: true } : undefined),
  };
});

export class PullRequestLinks extends Context.Service<
  PullRequestLinks,
  {
    readonly read: (
      key: PullRequestLinkKey,
    ) => Effect.Effect<GitHubPullRequestSummary | null, GitHubWorkspaceReadFailure, LinkServices>;
  }
>()("PullRequestLinks") {}

export const pullRequestLinksLayer: Layer.Layer<PullRequestLinks> = Layer.effect(
  PullRequestLinks,
  Effect.gen(function* () {
    const kept = yield* Cache.makeWith(
      (key: PullRequestLinkKey) =>
        pullRequestOfLink(key).pipe(
          Effect.tapError(logWorkspaceReadFailure),
          Effect.result,
          Effect.flatMap((read) =>
            Effect.map(
              Clock.currentTimeMillis,
              (now): KeptRead => ({ read, keptFor: keptFor(read, now) }),
            ),
          ),
        ),
      {
        capacity: KEPT_LINK.CAPACITY,
        requireServicesAt: "lookup",
        timeToLive: (exit) => (Exit.isSuccess(exit) ? exit.value.keptFor : Duration.zero),
      },
    );

    return {
      read: (key) =>
        Effect.gen(function* () {
          const held = yield* Cache.getOption(kept, key);

          if (Option.isSome(held) && Result.isFailure(held.value.read)) {
            return yield* answered(held.value);
          }

          const app = yield* GitHubApp;

          const reached = yield* app
            .repositoryPullRequestToken(key.workspaceId, key.repository, key.member)
            .pipe(Effect.tapError(logWorkspaceReadFailure));

          if (Option.isNone(reached)) return null;

          return yield* Effect.flatMap(Cache.get(kept, key), answered);
        }),
    };
  }),
);
