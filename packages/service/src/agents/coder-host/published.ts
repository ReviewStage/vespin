import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type AgentPullRequestPublished,
  type AgentPullRequestRead,
  type AgentPullRequestRow,
  readAgentPullRequests,
  recordAgentPullRequests,
} from "@repo/database/models/agent-pull-requests";
import {
  type AgentRepositoryEntry,
  besideOwn,
  readAgentRepositories,
} from "@repo/database/models/agent-repositories";
import {
  type Agent,
  hasRepository,
  type KeptPublished,
  readAgentKeptPublished,
  readAgentPublished,
  recordAgentPublishedRead,
  type WithRepository,
} from "@repo/database/models/agent-store";
import { ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import type { StoredPullRequest } from "@repo/database/schemas/agent";
import {
  type AgentPullRequest,
  type AgentPullRequestAnswer,
  PULL_REQUEST_STATE,
  pullRequestAuthorOf,
} from "@repo/features/agent-wire";
import { failureKind } from "@repo/runtime/effect";
import { sameRepository } from "@repo/wire";
import { Clock, Data, Duration, Effect, Option, Predicate } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { SqlClient } from "effect/sql";
import { reconsiderRunArchive } from "../../automations/run-archive.js";
import { recordServerEvent, SERVER_EVENT } from "../../events/server-events.js";
import { FAN_OUT } from "../../fan-out.js";
import {
  GitHubApp,
  type GitHubBearer,
  type GitHubRepositoryToken,
  type GitHubWorkspaceReadFailure,
} from "../../github/github-app.js";
import { pullRequestQueued } from "../../github/pull-request-merging.js";
import {
  branchStands,
  checkSummaryOf,
  checkSummaryOfHead,
  type GitHubPullRequest,
  headCheckFailed,
  headChecksOf,
  type PullRequestReadFailure,
  pullRequestByNumber,
  pullRequestOfBranch,
} from "../../github/pull-requests.js";
import { agentMember, agentWorkspace } from "../../github/workspace-repository.js";
import { CODER } from "./bounds.js";
import { causeCarriedBy, inheritedAll, linkCause } from "./from-message.js";

class RepositoryNotReachable extends Data.TaggedError("RepositoryNotReachable")<{
  readonly repository: string;
}> {}

type PublishedReadFailure = StoreFailure | GitHubWorkspaceReadFailure | RepositoryNotReachable;

type PublishedServices = DatabaseServices | HttpClient.HttpClient | GitHubApp;

type PullRequestEnd = typeof PULL_REQUEST_STATE.MERGED | typeof PULL_REQUEST_STATE.CLOSED;

interface Published {
  readonly answer: AgentPullRequestAnswer;
  readonly stored: StoredPullRequest | null;
  readonly failedChecks: readonly string[];
  readonly ended: PullRequestEnd | undefined;
}

function wirePullRequestOf(
  found: GitHubPullRequest,
  checks: AgentPullRequest["checks"],
  queued: boolean,
): AgentPullRequest {
  return {
    number: found.number,
    title: found.title,
    url: found.url,
    state: found.state,
    checks,
    additions: found.additions,
    deletions: found.deletions,
    changedFiles: found.changedFiles,
    ...(queued && found.state === PULL_REQUEST_STATE.OPEN ? { queued: true } : undefined),
    ...pullRequestAuthorOf(found),
  };
}

function queuedOf(
  bearer: GitHubBearer,
  repository: string,
  found: GitHubPullRequest,
  kept: StoredPullRequest | null,
): Effect.Effect<boolean, never, HttpClient.HttpClient> {
  if (found.state !== PULL_REQUEST_STATE.OPEN) return Effect.succeed(false);
  const keptQueued = kept !== null && kept.number === found.number && kept.queued === true;

  return pullRequestQueued(bearer, repository, found.number).pipe(
    Effect.catch(() => Effect.succeed(keptQueued)),
  );
}

function withChecks(
  bearer: GitHubBearer,
  repository: string,
  found: GitHubPullRequest,
  kept: StoredPullRequest | null,
): Effect.Effect<Published, PullRequestReadFailure, HttpClient.HttpClient> {
  const read = Effect.all([
    headChecksOf(bearer, repository, found.headSha),
    queuedOf(bearer, repository, found, kept),
  ]);

  return Effect.map(read, ([checks, queued]) => {
    const pullRequest = wirePullRequestOf(found, checkSummaryOfHead(checks), queued);

    const stored: StoredPullRequest = {
      ...pullRequest,
      headSha: found.headSha,
      ...(found.mergedAt === undefined ? undefined : { mergedAt: found.mergedAt }),
    };

    return {
      answer: { repository, branch: found.headRef, pullRequest },
      stored,
      failedChecks: checks.checks.filter(headCheckFailed).map((check) => check.name),
      ended: firstSeenEnd(found, kept),
    };
  });
}

function firstSeenEnd(
  found: GitHubPullRequest,
  kept: StoredPullRequest | null,
): PullRequestEnd | undefined {
  if (found.state !== PULL_REQUEST_STATE.MERGED && found.state !== PULL_REQUEST_STATE.CLOSED) {
    return undefined;
  }

  const seen = kept !== null && kept.number === found.number && kept.state === found.state;

  return seen ? undefined : found.state;
}

function nothing(agent: Agent): Published {
  return {
    answer: { repository: agent.repository, branch: null, pullRequest: null },
    stored: null,
    failedChecks: [],
    ended: undefined,
  };
}

export const repositoryPullRequestReach = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  repository: string,
): Effect.fn.Return<GitHubRepositoryToken, PublishedReadFailure, PublishedServices> {
  const workspace = yield* agentWorkspace(userId, agent);
  const app = yield* GitHubApp;

  const reached = Option.isNone(workspace)
    ? Option.none()
    : yield* app.repositoryPullRequestToken(
        workspace.value,
        repository,
        sameRepository(repository, agent.repository) ? agentMember(agent) : undefined,
      );

  if (Option.isNone(reached)) {
    return yield* new RepositoryNotReachable({ repository });
  }

  return reached.value;
});

export const agentPullRequestReach = (
  userId: string,
  agent: WithRepository<Agent>,
  repository: string = agent.repository,
) => repositoryPullRequestReach(userId, agent, repository);

const publishedOnGitHub = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
): Effect.fn.Return<Published, PublishedReadFailure, PublishedServices> {
  if (agent.branch === null) return nothing(agent);

  if (!hasRepository(agent)) return nothing(agent);
  const reached = yield* agentPullRequestReach(userId, agent);

  if (agent.branch === reached.repository.defaultBranch) return nothing(agent);
  const { bearer } = reached;
  const ofBranch = yield* pullRequestOfBranch(bearer, agent.repository, agent.branch);

  if (Option.isSome(ofBranch)) {
    const kept = yield* readAgentPublished(userId, agent.id);

    return yield* withChecks(bearer, agent.repository, ofBranch.value, kept);
  }

  const pushed = yield* branchStands(bearer, agent.repository, agent.branch);

  return pushed
    ? {
        answer: { repository: agent.repository, branch: agent.branch, pullRequest: null },
        stored: null,
        failedChecks: [],
        ended: undefined,
      }
    : nothing(agent);
});

interface LinkedRead {
  readonly read: AgentPullRequestPublished;
  readonly ended: PullRequestEnd | undefined;
}

function readAgain(row: AgentPullRequestRow, delivered: readonly string[]): boolean {
  const { state } = row.pullRequest;

  if (state === PULL_REQUEST_STATE.MERGED) return false;

  if (delivered.length > 0) return delivered.includes(row.headBranch);

  return state !== PULL_REQUEST_STATE.CLOSED;
}

const linkedOnGitHub = (
  userId: string,
  agent: Agent,
  repository: string,
  rows: readonly AgentPullRequestRow[],
  delivered: readonly string[],
): Effect.Effect<readonly LinkedRead[], never, PublishedServices> =>
  Effect.gen(function* () {
    const asked = rows.filter((row) => readAgain(row, delivered));

    if (asked.length === 0) return [];
    const { bearer } = yield* repositoryPullRequestReach(userId, agent, repository);

    const read = yield* Effect.forEach(
      asked,
      (row) =>
        Effect.gen(function* () {
          const found = yield* pullRequestByNumber(bearer, repository, row.pullRequest.number);

          if (Option.isNone(found)) return [];

          const { stored, failedChecks, ended } = yield* withChecks(
            bearer,
            repository,
            found.value,
            row.pullRequest,
          );

          if (stored === null) return [];

          return [
            {
              read: { repository, headBranch: row.headBranch, pullRequest: stored, failedChecks },
              ended,
            },
          ];
        }).pipe(Effect.catch(linkedUnread)),
      { concurrency: "unbounded" },
    );

    return read.flat();
  }).pipe(Effect.catch(linkedUnread));

function linkedUnread(cause: unknown): Effect.Effect<readonly LinkedRead[]> {
  return Effect.as(
    Effect.logWarning(
      `an agent's linked pull requests could not be read again: ${failureKind(cause)}`,
    ),
    [],
  );
}

const linkNewPullRequests = (agent: Agent, made: readonly AgentPullRequestRead[]) =>
  Effect.gen(function* () {
    if (made.length === 0) return;
    const cause = inheritedAll(yield* causeCarriedBy(agent));

    yield* Effect.forEach(made, (read) =>
      linkCause(
        {
          kind: ORIGIN_SUBJECT.PULL_REQUEST,
          repository: read.repository,
          number: read.pullRequest.number,
        },
        cause,
      ),
    );
  });

const recordRepository = (
  userId: string,
  agent: Agent,
  repository: string,
  found: Published,
  delivered: readonly string[],
) =>
  Effect.gen(function* () {
    const lowered = repository.toLowerCase();
    const current = found.stored?.number;

    const db = yield* memberDb(userId);

    const known = (yield* readAgentPullRequests(db, agent.id)).filter(
      (row) => row.repository.toLowerCase() === lowered,
    );

    const rows = known.filter((row) => row.pullRequest.number !== current);

    const linked = yield* linkedOnGitHub(userId, agent, repository, rows, delivered);
    const { stored, failedChecks, answer } = found;

    const newest =
      stored === null || answer.branch === null
        ? []
        : [{ repository, headBranch: answer.branch, pullRequest: stored, failedChecks }];

    const recorded = [...newest, ...linked.map((each) => each.read)];

    const fresh = recorded.filter(
      (read) => !known.some((row) => row.pullRequest.number === read.pullRequest.number),
    );

    const firstMerged = yield* Effect.flatMap(SqlClient.SqlClient, (client) =>
      client.withTransaction(
        Effect.tap(recordAgentPullRequests(db, agent.id, recorded), () =>
          linkNewPullRequests(agent, fresh),
        ),
      ),
    );

    yield* afterRecorded(agent, firstMerged, [found.ended, ...linked.map((each) => each.ended)]);
  });

export const agentPublished = /* @__PURE__ */ Effect.fn("web/agentPublished")(function* (
  userId: string,
  agent: Agent,
  delivered: readonly string[] = [],
): Effect.fn.Return<AgentPullRequestAnswer, PublishedReadFailure, PublishedServices> {
  yield* extrasPublished(userId, agent, delivered);
  const found = yield* publishedOnGitHub(userId, agent);
  const at = yield* Clock.currentTimeMillis;
  const read = { at, branch: agent.branch, pushed: found.answer.branch !== null };

  if (hasRepository(agent))
    yield* recordRepository(userId, agent, agent.repository, found, delivered);
  yield* recordAgentPublishedRead(userId, agent.id, read);

  return found.answer;
});

export const agentPublishedUnwritten = /* @__PURE__ */ Effect.fn("web/agentPublishedUnwritten")(
  function* (
    userId: string,
    agent: Agent,
  ): Effect.fn.Return<AgentPullRequestAnswer, PublishedReadFailure, PublishedServices> {
    const found = yield* publishedOnGitHub(userId, agent);

    return found.answer;
  },
);

const afterRecorded = (
  agent: Agent,
  firstMerged: number,
  ended: readonly (PullRequestEnd | undefined)[],
) =>
  Effect.gen(function* () {
    yield* Effect.forEach(
      Array.from({ length: firstMerged }),
      () =>
        recordServerEvent(
          SERVER_EVENT.PULL_REQUEST_MERGE,
          { userId: agent.userId, workspaceId: agent.organizationId },
          {},
        ),
      { discard: true },
    );
    const endedAny = firstMerged > 0 || ended.some((each) => each !== undefined);

    if (endedAny && agent.automationRunId !== null) yield* reconsiderRunArchive(agent.id);
  });

const extraPublishedOnGitHub = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  extra: AgentRepositoryEntry & { readonly headBranch: string },
): Effect.fn.Return<Published, PublishedReadFailure, PublishedServices> {
  const none: Published = {
    answer: { repository: extra.repository, branch: null, pullRequest: null },
    stored: null,
    failedChecks: [],
    ended: undefined,
  };

  const reached = yield* repositoryPullRequestReach(userId, agent, extra.repository);

  if (extra.headBranch === reached.repository.defaultBranch) return none;
  const ofBranch = yield* pullRequestOfBranch(reached.bearer, extra.repository, extra.headBranch);

  if (Option.isNone(ofBranch)) return none;

  return yield* withChecks(reached.bearer, extra.repository, ofBranch.value, extra.pullRequest);
});

const extrasPublished = (userId: string, agent: Agent, delivered: readonly string[]) =>
  Effect.gen(function* () {
    const extras = besideOwn(agent.repository, yield* readAgentRepositories(userId, agent.id));
    yield* Effect.forEach(
      extras,
      (extra) => {
        const { headBranch } = extra;

        if (headBranch === null) return Effect.void;

        return Effect.gen(function* () {
          const found = yield* extraPublishedOnGitHub(userId, agent, { ...extra, headBranch });
          yield* recordRepository(userId, agent, extra.repository, found, delivered);
        }).pipe(Effect.catch(extraUnread));
      },
      { concurrency: FAN_OUT.GITHUB, discard: true },
    );
  }).pipe(Effect.catch(extraUnread));

function extraUnread(cause: unknown): Effect.Effect<void> {
  return Effect.logWarning(
    `an extra repository's pull request could not be read again: ${failureKind(cause)}`,
  );
}

export const pullRequestOfNumber = /* @__PURE__ */ Effect.fnUntraced(function* (
  bearer: GitHubBearer,
  repository: string,
  number: number,
): Effect.fn.Return<
  Option.Option<{ readonly branch: string; readonly pullRequest: AgentPullRequest }>,
  PullRequestReadFailure,
  HttpClient.HttpClient
> {
  const found = yield* pullRequestByNumber(bearer, repository, number);

  if (Option.isNone(found)) return Option.none();
  const checks = yield* checkSummaryOf(bearer, repository, found.value.headSha);
  const queued = yield* queuedOf(bearer, repository, found.value, null);

  return Option.some({
    branch: found.value.headRef,
    pullRequest: wirePullRequestOf(found.value, checks, queued),
  });
});

export const agentPullRequestOfNumber = /* @__PURE__ */ Effect.fn("web/agentPullRequestOfNumber")(
  function* (
    userId: string,
    agent: Agent,
    number: number,
  ): Effect.fn.Return<AgentPullRequestAnswer, PublishedReadFailure, PublishedServices> {
    if (!hasRepository(agent)) return nothing(agent).answer;
    const { bearer } = yield* agentPullRequestReach(userId, agent);
    const found = yield* pullRequestOfNumber(bearer, agent.repository, number);

    if (Option.isNone(found)) return nothing(agent).answer;

    return { repository: agent.repository, ...found.value };
  },
);

function keptAnswer(agent: Agent, kept: KeptPublished): AgentPullRequestAnswer {
  if (kept.published === null) {
    const branch = kept.read.pushed ? kept.read.branch : null;

    return { repository: agent.repository, branch, pullRequest: null };
  }

  const { headSha: _headSha, mergedAt: _mergedAt, ...pullRequest } = kept.published;

  return { repository: agent.repository, branch: kept.read.branch, pullRequest };
}

function keptStands(agent: Agent, ended: boolean, kept: KeptPublished, now: number): boolean {
  if (agent.archivedAt !== null) return true;
  const state = kept.published?.state;
  const age = now - kept.read.at;

  if (ended && state === PULL_REQUEST_STATE.MERGED) return true;

  if (ended && state === PULL_REQUEST_STATE.CLOSED) {
    return age < Duration.toMillis(CODER.PUBLISHED_CLOSED_FRESH);
  }

  return age < Duration.toMillis(CODER.PUBLISHED_ROW_FRESH);
}

function rateLimited(failure: PublishedReadFailure): boolean {
  return (
    Predicate.isTagged(failure, "GitHubRateLimited") ||
    Predicate.isTagged(failure, "GitHubForbidden")
  );
}

export const lookupPublished = (
  userId: string,
  agent: Agent,
  ended: boolean,
): Effect.Effect<AgentPullRequestAnswer, PublishedReadFailure, PublishedServices> =>
  Effect.gen(function* () {
    const row = yield* readAgentKeptPublished(userId, agent.id);
    const kept = row !== null && row.read.branch === agent.branch ? row : null;
    const now = yield* Clock.currentTimeMillis;

    if (kept !== null && keptStands(agent, ended, kept, now)) return keptAnswer(agent, kept);

    return yield* agentPublished(userId, agent).pipe(
      Effect.catch((failure) =>
        kept !== null && rateLimited(failure)
          ? Effect.succeed(keptAnswer(agent, kept))
          : Effect.fail(failure),
      ),
    );
  });
