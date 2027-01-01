import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import {
  claimedRedPullRequestNotice,
  type RedPullRequestCandidate,
  redPullRequestCandidates,
  redPullRequestNoticeDay,
  releasedRedPullRequestNotice,
} from "@repo/database/models/red-pull-requests";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { APP_LINE, storeWriter } from "@repo/database/models/writer";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { repositoryPullRequestReach } from "../agents/coder-host/published.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { pullRequestByNumber, pullRequestChecks } from "../github/pull-requests.js";
import {
  type ManagerRedPullRequests,
  type RedPullRequest,
  type RedPullRequestRead,
  redPullRequestsByManager,
  redPullRequestsText,
} from "../github/red-pull-requests.js";
import { type CronMonitor, sentryCronCheckIns } from "../observability/sentry.js";
import type { WebRoutes } from "../route.js";
import { sweptConflictingPullRequests } from "./conflicting-pull-request-sweep.js";
import {
  CRON_JOB,
  MAINTENANCE_RED_PULL_REQUESTS_PATH,
  RED_PULL_REQUEST_SWEEP,
} from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

const RED_PULL_REQUESTS_MONITOR: CronMonitor = {
  slug: CRON_JOB.RED_PULL_REQUESTS,
  crontab: RED_PULL_REQUEST_SWEEP.CRONTAB,
  maxRuntimeMinutes: 5,
  checkInMarginMinutes: 5,
  failuresBeforeIssue: 1,
};

function candidateKey(candidate: RedPullRequestCandidate): string {
  return JSON.stringify([
    candidate.organizationId,
    candidate.repository.toLowerCase(),
    candidate.number,
  ]);
}

function groupedPerPullRequest(
  candidates: readonly RedPullRequestCandidate[],
): readonly (readonly RedPullRequestCandidate[])[] {
  const groups = new Map<string, RedPullRequestCandidate[]>();

  for (const candidate of candidates) {
    const key = candidateKey(candidate);
    const group = groups.get(key);

    if (group === undefined) groups.set(key, [candidate]);
    else if (group.length < RED_PULL_REQUEST_SWEEP.AGENTS_TRIED_PER_PULL_REQUEST)
      group.push(candidate);
  }

  return [...groups.values()];
}

const readOnGitHub = (candidate: RedPullRequestCandidate) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(candidate.agentUserId, candidate.agentId);

    if (Option.isNone(agent)) return [];

    const { bearer } = yield* repositoryPullRequestReach(
      candidate.agentUserId,
      agent.value,
      candidate.repository,
    );

    const found = yield* pullRequestByNumber(bearer, candidate.repository, candidate.number);

    if (Option.isNone(found)) return [];
    const checks = yield* pullRequestChecks(bearer, candidate.repository, candidate.number);
    const read: RedPullRequestRead = { candidate, state: found.value.state, checks };

    return [read];
  }).pipe(
    Effect.timeout(RED_PULL_REQUEST_SWEEP.READ_BUDGET),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a red pull request could not be read: ${failureKind(failure)}`),
        [],
      ),
    ),
    Effect.annotateLogs({ agentId: candidate.agentId }),
  );

const readThroughAny = (group: readonly RedPullRequestCandidate[]) =>
  Effect.gen(function* () {
    for (const candidate of group) {
      const read = yield* readOnGitHub(candidate);

      if (read.length > 0) return read;
    }

    return [];
  });

const visibleToManager = (batch: ManagerRedPullRequests) =>
  Effect.map(
    Effect.flatMap(memberDb(batch.managerUserId), (db) =>
      readTaskHeaders(
        db,
        batch.pullRequests.map((red) => red.taskId),
      ),
    ),
    (visible) => batch.pullRequests.filter((red) => visible.has(red.taskId)),
  );

const released = (claimed: readonly RedPullRequest[], at: Date) =>
  Effect.forEach(
    claimed,
    (red) =>
      releasedRedPullRequestNotice({
        organizationId: red.organizationId,
        repository: red.repository,
        number: red.number,
        at,
      }),
    { discard: true },
  ).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a red pull request notice was not released: ${failureKind(failure)}`),
    ),
  );

const told = (batch: ManagerRedPullRequests, at: Date) =>
  Effect.gen(function* () {
    const visible = yield* visibleToManager(batch);
    const manager = yield* readAgent(batch.managerUserId, batch.managerAgentId);

    if (Option.isNone(manager)) return 0;
    const managerSessions = yield* routedSessions(batch.managerUserId);

    const claimed = yield* Effect.filter(visible, (red) =>
      claimedRedPullRequestNotice({
        organizationId: red.organizationId,
        repository: red.repository,
        number: red.number,
        at,
      }).pipe(
        Effect.catch((failure) =>
          Effect.as(
            Effect.logWarning(
              `a red pull request notice could not be claimed: ${failureKind(failure)}`,
            ),
            false,
          ),
        ),
      ),
    );

    if (claimed.length === 0) return 0;

    const clientKey = JSON.stringify([
      RED_PULL_REQUEST_SWEEP.CLIENT_KEY,
      batch.managerAgentId,
      redPullRequestNoticeDay(at),
      claimed.map((red) => [red.repository.toLowerCase(), red.number]),
    ]);

    return yield* steerAgent(
      managerSessions,
      storeWriter({ tools: CODER_TOOL_SET }),
      batch.managerUserId,
      manager.value,
      {
        text: redPullRequestsText(claimed, at.getTime()),
        clientKey,
        ...APP_LINE,
      },
    ).pipe(
      Effect.as(claimed.length),
      Effect.catch((refusal) =>
        Effect.as(
          Effect.andThen(
            Effect.logWarning(`a red pull request notice was refused: ${refusal.error}`),
            released(claimed, at),
          ),
          0,
        ),
      ),
    );
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a red pull request notice was not sent: ${failureKind(failure)}`),
        0,
      ),
    ),
    Effect.annotateLogs({ agentId: batch.managerAgentId }),
  );

const sweptRedPullRequests = /* @__PURE__ */ Effect.fn("web/sweptRedPullRequests")(function* () {
  const now = yield* Clock.currentTimeMillis;
  const at = new Date(now);

  const rows = yield* redPullRequestCandidates(at, RED_PULL_REQUEST_SWEEP.CANDIDATES_PER_RUN);

  if (rows.length === RED_PULL_REQUEST_SWEEP.CANDIDATES_PER_RUN) {
    yield* Effect.logWarning(
      `the red pull request sweep was full at ${rows.length} rows, so some pull requests may have been left out`,
    );
  }

  const candidates = groupedPerPullRequest(rows);

  const reads = yield* Effect.forEach(candidates, readThroughAny, {
    concurrency: RED_PULL_REQUEST_SWEEP.READ_CONCURRENCY,
  });

  const batches = redPullRequestsByManager(reads.flat(), now);
  const noticed = yield* Effect.forEach(batches, (batch) => told(batch, at));
  const pullRequestsTold = noticed.reduce((sum, each) => sum + each, 0);

  yield* Effect.logInfo(
    `red pull requests: ${candidates.length} read, ${pullRequestsTold} told to ${batches.length} Managers`,
  );

  const conflicting = yield* sweptConflictingPullRequests().pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`conflicting pull requests were not swept: ${failureKind(failure)}`),
        undefined,
      ),
    ),
  );

  return {
    read: candidates.length,
    managers: batches.length,
    told: pullRequestsTold,
    ...(conflicting === undefined ? undefined : { conflicting }),
  };
});

export function redPullRequestSweepApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  const monitor = sentryCronCheckIns(RED_PULL_REQUESTS_MONITOR);

  return scheduledCallApp(MAINTENANCE_RED_PULL_REQUESTS_PATH, CRON_JOB.RED_PULL_REQUESTS, () =>
    monitor.run(sweptRedPullRequests()),
  );
}
