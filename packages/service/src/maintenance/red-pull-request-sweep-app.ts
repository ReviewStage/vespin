import type { DatabaseServices } from "@repo/database/core/query";
import { hasRepository, readAgent } from "@repo/database/models/agent-store";
import {
  claimedRedPullRequestNotice,
  prunedRedPullRequestNotices,
  type RedPullRequestCandidate,
  redPullRequestCandidates,
  redPullRequestNoticeDay,
} from "@repo/database/models/red-pull-requests";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { Clock, Duration, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { agentPullRequestReach } from "../agents/coder-host/published.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import { pullRequestByNumber, pullRequestChecks } from "../github/pull-requests.js";
import {
  type ManagerRedPullRequests,
  type RedPullRequestRead,
  redPullRequestsByManager,
  redPullRequestsText,
} from "../github/red-pull-requests.js";
import type { WebRoutes } from "../route.js";
import {
  MAINTENANCE_RED_PULL_REQUESTS_PATH,
  RED_PULL_REQUEST_SWEEP,
} from "./maintenance-bounds.js";
import { scheduledCallApp } from "./scheduled-call-app.js";

function candidateKey(candidate: RedPullRequestCandidate): string {
  return JSON.stringify([
    candidate.organizationId,
    candidate.repository.toLowerCase(),
    candidate.number,
  ]);
}

function onePerPullRequest(
  candidates: readonly RedPullRequestCandidate[],
): readonly RedPullRequestCandidate[] {
  const kept = new Map<string, RedPullRequestCandidate>();

  for (const candidate of candidates) {
    const key = candidateKey(candidate);

    if (!kept.has(key)) kept.set(key, candidate);
  }

  return [...kept.values()];
}

const readOnGitHub = (candidate: RedPullRequestCandidate) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(candidate.agentUserId, candidate.agentId);

    if (Option.isNone(agent) || !hasRepository(agent.value)) return [];

    const { bearer } = yield* agentPullRequestReach(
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

const told = (batch: ManagerRedPullRequests, at: Date) =>
  Effect.gen(function* () {
    const claimed = yield* Effect.filter(batch.pullRequests, (red) =>
      claimedRedPullRequestNotice({
        organizationId: red.organizationId,
        repository: red.repository,
        number: red.number,
        managerAgentId: batch.managerAgentId,
        at,
      }),
    );

    if (claimed.length === 0) return 0;
    const manager = yield* readAgent(batch.managerUserId, batch.managerAgentId);

    if (Option.isNone(manager)) return 0;
    const keys = claimed.map((red) => `${red.repository.toLowerCase()}#${red.number}`).join(",");

    return yield* steerAgent(
      yield* routedSessions(batch.managerUserId),
      storeWriter({ tools: CODER_TOOL_SET }),
      batch.managerUserId,
      manager.value,
      {
        text: redPullRequestsText(claimed, at.getTime()),
        clientKey: `red-pull-requests:${batch.managerAgentId}:${redPullRequestNoticeDay(at)}:${keys}`,
        sender: { kind: MESSAGE_SENDER.APP },
        metadata: APP_LINE_METADATA,
        serverWords: "",
        mentionWords: "",
      },
    ).pipe(
      Effect.as(claimed.length),
      Effect.catch((refusal) =>
        Effect.as(Effect.logWarning(`a red pull request notice was refused: ${refusal.error}`), 0),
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

export const sweptRedPullRequests = /* @__PURE__ */ Effect.fn("web/sweptRedPullRequests")(
  function* () {
    const now = yield* Clock.currentTimeMillis;
    const at = new Date(now);

    yield* prunedRedPullRequestNotices(
      new Date(now - Duration.toMillis(RED_PULL_REQUEST_SWEEP.KEEP_NOTICES_FOR)),
    );

    const candidates = onePerPullRequest(
      yield* redPullRequestCandidates(RED_PULL_REQUEST_SWEEP.CANDIDATES_PER_RUN),
    );

    const reads = yield* Effect.forEach(candidates, readOnGitHub, {
      concurrency: RED_PULL_REQUEST_SWEEP.READ_CONCURRENCY,
    });

    const batches = redPullRequestsByManager(reads.flat(), now);
    const noticed = yield* Effect.forEach(batches, (batch) => told(batch, at));
    const pullRequestsTold = noticed.reduce((sum, each) => sum + each, 0);

    yield* Effect.logInfo(
      `red pull requests: ${candidates.length} read, ${pullRequestsTold} told to ${batches.length} Managers`,
    );

    return { read: candidates.length, managers: batches.length, told: pullRequestsTold };
  },
);

export function redPullRequestSweepApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | HttpClient.HttpClient | GitHubApp | SandboxRegistry
> {
  return scheduledCallApp(MAINTENANCE_RED_PULL_REQUESTS_PATH, () => sweptRedPullRequests());
}
