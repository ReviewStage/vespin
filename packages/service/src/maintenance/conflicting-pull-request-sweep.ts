import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import {
  openManagedPullRequestCandidates,
  type RedPullRequestCandidate,
} from "@repo/database/models/red-pull-requests";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { APP_LINE, storeWriter } from "@repo/database/models/writer";
import { failureKind } from "@repo/runtime/effect";
import { Array as Arr, Clock, Duration, Effect, Option } from "effect";
import { FORK_KEY } from "../agents/coder-host/fork-key.js";
import { repositoryPullRequestReach } from "../agents/coder-host/published.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { STEER_OUTCOME, steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  type ConflictingPullRequest,
  conflictingPullRequests,
  conflictingPullRequestText,
  MergeabilityAnswerSchema,
  mergeabilityQuery,
  mergeabilityVariables,
  standingsOf,
} from "../github/conflicting-pull-requests.js";
import type { GitHubBearer } from "../github/github-app.js";
import { CONFLICTING_PULL_REQUEST_SWEEP } from "./maintenance-bounds.js";

interface RepositoryCandidates {
  readonly agents: readonly RedPullRequestCandidate[];
  readonly pullRequests: readonly RedPullRequestCandidate[];
}

function groupedPerRepository(
  candidates: readonly RedPullRequestCandidate[],
): readonly RepositoryCandidates[] {
  const groups = new Map<string, Map<string, RedPullRequestCandidate[]>>();

  for (const candidate of candidates) {
    const organization =
      groups.get(candidate.organizationId) ?? new Map<string, RedPullRequestCandidate[]>();

    groups.set(candidate.organizationId, organization);
    const repository = candidate.repository.toLowerCase();
    const rows = organization.get(repository) ?? [];

    organization.set(repository, [...rows, candidate]);
  }

  return [...groups.values()].flatMap((organization) =>
    [...organization.values()].map((rows) => ({
      agents: [...new Map(rows.map((each) => [each.agentId, each])).values()].slice(
        0,
        CONFLICTING_PULL_REQUEST_SWEEP.AGENTS_TRIED_PER_REPOSITORY,
      ),
      pullRequests: [...new Map(rows.map((each) => [each.number, each])).values()],
    })),
  );
}

const bearerThrough = (candidate: RedPullRequestCandidate) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(candidate.agentUserId, candidate.agentId);

    if (Option.isNone(agent)) return Option.none<GitHubBearer>();

    const reached = yield* repositoryPullRequestReach(
      candidate.agentUserId,
      agent.value,
      candidate.repository,
    );

    return Option.some(reached.bearer);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a repository could not be reached: ${failureKind(failure)}`),
        Option.none<GitHubBearer>(),
      ),
    ),
    Effect.annotateLogs({ agentId: candidate.agentId }),
  );

const readRepository = (group: RepositoryCandidates) =>
  Effect.gen(function* () {
    const [first] = group.pullRequests;

    if (first === undefined) return [];
    let bearer = Option.none<GitHubBearer>();

    for (const candidate of group.agents) {
      bearer = yield* bearerThrough(candidate);

      if (Option.isSome(bearer)) break;
    }

    if (Option.isNone(bearer)) return [];
    const { client } = bearer.value;

    const chunks = Arr.chunksOf(
      group.pullRequests,
      CONFLICTING_PULL_REQUEST_SWEEP.PULL_REQUESTS_PER_QUERY,
    );

    const found = yield* Effect.forEach(chunks, (chunk) =>
      client
        .graphqlPartial(
          mergeabilityQuery(chunk.length),
          mergeabilityVariables(
            first.repository,
            chunk.map((each) => each.number),
          ),
          MergeabilityAnswerSchema,
        )
        .pipe(
          Effect.timeout(CONFLICTING_PULL_REQUEST_SWEEP.READ_BUDGET),
          Effect.map((answer) => conflictingPullRequests(chunk, standingsOf(answer.data))),
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning(
                `pull requests' mergeability could not be read: ${failureKind(failure)}`,
              ),
              [],
            ),
          ),
        ),
    );

    return found.flat();
  });

const told = (conflicting: ConflictingPullRequest) =>
  Effect.gen(function* () {
    const { candidate } = conflicting;

    const visible = yield* readTaskHeaders(yield* memberDb(candidate.managerUserId), [
      candidate.taskId,
    ]);

    if (!visible.has(candidate.taskId)) return false;
    const manager = yield* readAgent(candidate.managerUserId, candidate.managerAgentId);

    if (Option.isNone(manager)) return false;

    const outcome = yield* steerAgent(
      yield* routedSessions(candidate.managerUserId),
      storeWriter({ tools: CODER_TOOL_SET }),
      candidate.managerUserId,
      manager.value,
      {
        text: conflictingPullRequestText(conflicting),
        clientKey: conflicting.clientKey,
        forkKey: FORK_KEY.pullRequest(candidate.repository, candidate.number),
        ...APP_LINE,
      },
    );

    return outcome !== STEER_OUTCOME.REPEATED;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `a conflicting pull request notice was not sent: ${failureKind(failure)}`,
        ),
        false,
      ),
    ),
    Effect.annotateLogs({ agentId: conflicting.candidate.managerAgentId }),
  );

export const sweptConflictingPullRequests = /* @__PURE__ */ Effect.fn(
  "web/sweptConflictingPullRequests",
)(function* () {
  const startedAt = yield* Clock.currentTimeMillis;
  const deadline = startedAt + Duration.toMillis(CONFLICTING_PULL_REQUEST_SWEEP.READS_BUDGET);

  const repositories = groupedPerRepository(
    yield* openManagedPullRequestCandidates(
      new Date(startedAt),
      CONFLICTING_PULL_REQUEST_SWEEP.CANDIDATES_PER_RUN,
    ),
  );

  const conflicting = yield* Effect.forEach(
    repositories,
    (group) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        now >= deadline ? Effect.succeed([]) : readRepository(group),
      ),
    { concurrency: CONFLICTING_PULL_REQUEST_SWEEP.READ_CONCURRENCY },
  );

  const sent = yield* Effect.forEach(conflicting.flat(), told);
  const toldCount = sent.filter(Boolean).length;

  yield* Effect.logInfo(
    `conflicting pull requests: ${repositories.length} repositories read, ${conflicting.flat().length} conflicting, ${toldCount} told`,
  );

  return {
    repositories: repositories.length,
    conflicting: conflicting.flat().length,
    told: toldCount,
  };
});
