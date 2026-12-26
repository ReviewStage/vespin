import {
  type Agent,
  readAgent,
  readVisibleAgentWorkspace,
} from "@repo/database/models/agent-store";
import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { Duration, Effect, Option, Schema } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
} from "../due-checks/due-check-handler.js";
import { GitHubApp } from "./github-app.js";
import {
  enqueuePullRequest,
  MERGE_STATE_STATUS,
  pullRequestQueueStanding,
  type QueueStanding,
} from "./pull-request-merging.js";
import { repositoryMember } from "./workspace-repository.js";

const UNQUEUED_PULL_REQUEST = {
  RECHECK_AFTER: Duration.minutes(3),
  RECHECK_STEP: Duration.minutes(1),
} as const;

const UnqueuedPullRequestSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  repository: Schema.String,
  number: Schema.Int,
  branch: Schema.String,
  headSha: Schema.String,
});

export type UnqueuedPullRequest = typeof UnqueuedPullRequestSchema.Type;

const UnqueuedPullRequestJson = Schema.fromJsonString(UnqueuedPullRequestSchema);

const encodeUnqueuedPullRequest = Schema.encodeSync(UnqueuedPullRequestJson);

const decodeUnqueuedPullRequest = Schema.decodeUnknownOption(UnqueuedPullRequestJson);

function recheckDueAt(checkedAt: number): number {
  const step = Duration.toMillis(UNQUEUED_PULL_REQUEST.RECHECK_STEP);
  const after = Duration.toMillis(UNQUEUED_PULL_REQUEST.RECHECK_AFTER);

  return Math.ceil((checkedAt + after) / step) * step;
}

export const unqueuedPullRequestRecheckArmed = (pull: UnqueuedPullRequest, checkedAt: number) =>
  armDueCheck({
    kind: DUE_CHECK_KIND.UNQUEUED_PULL_REQUEST,
    id: encodeUnqueuedPullRequest(pull),
    dueAt: recheckDueAt(checkedAt),
  });

function stillLeftUnqueued(standing: QueueStanding, pull: UnqueuedPullRequest): boolean {
  return (
    standing.open &&
    standing.armed &&
    !standing.queued &&
    standing.headBranch === pull.branch &&
    standing.headSha === pull.headSha &&
    standing.mergeStateStatus === MERGE_STATE_STATUS.CLEAN
  );
}

const REFUSED_FAILURES = [
  "GitHubNotFound",
  "GitHubForbidden",
  "GitHubUnauthorized",
  "GitHubRejected",
  "GitHubUnreadable",
  "GitHubMemberTokensUnavailable",
  "SchemaError",
] as const;

const agentWriteToken = (pull: UnqueuedPullRequest, agent: Agent) =>
  Effect.gen(function* () {
    const workspace = yield* readVisibleAgentWorkspace(pull.userId, agent.id);

    if (Option.isNone(workspace)) return Option.none();
    const app = yield* GitHubApp;

    const member = yield* repositoryMember(agent, pull.repository);

    return yield* app.repositoryWriteToken(workspace.value, pull.repository, member);
  });

const enqueuedIfLeft = (pull: UnqueuedPullRequest) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(pull.userId, pull.agentId);

    if (Option.isNone(agent)) return DUE_CHECK_SETTLED;
    const reached = yield* agentWriteToken(pull, agent.value);

    if (Option.isNone(reached)) return DUE_CHECK_SETTLED;
    const { bearer } = reached.value;
    const standing = yield* pullRequestQueueStanding(bearer, pull.repository, pull.number);

    if (Option.isNone(standing) || !stillLeftUnqueued(standing.value, pull)) {
      return DUE_CHECK_SETTLED;
    }

    const position = yield* enqueuePullRequest(bearer, standing.value.id, pull.headSha);
    const said = { repository: pull.repository, pullRequest: pull.number, headSha: pull.headSha };

    if (Option.isNone(position)) {
      yield* Effect.logWarning(
        "github: GitHub answered the service's enqueue of an armed pull request with no queue entry",
        said,
      );

      return DUE_CHECK_SETTLED;
    }

    yield* Effect.logInfo("github: the service queued an armed pull request GitHub left unqueued", {
      ...said,
      agentId: pull.agentId,
      position: position.value,
    });

    return DUE_CHECK_ACTED;
  });

export const unqueuedPullRequestDueCheck: DueCheckHandler = {
  handle: (id) =>
    Effect.gen(function* () {
      const pull = decodeUnqueuedPullRequest(id);

      if (Option.isNone(pull)) {
        yield* Effect.logError(
          "an unqueued pull request's due check did not decode; it is dropped",
        );

        return DUE_CHECK_SETTLED;
      }

      const app = yield* Effect.serviceOption(GitHubApp);

      if (Option.isNone(app)) return DUE_CHECK_SETTLED;

      return yield* enqueuedIfLeft(pull.value).pipe(
        Effect.provideService(GitHubApp, app.value),
        Effect.catchTag(REFUSED_FAILURES, (failure) =>
          Effect.as(
            Effect.logWarning("github: an armed pull request left unqueued could not be queued", {
              repository: pull.value.repository,
              pullRequest: pull.value.number,
              failure: failure._tag,
            }),
            DUE_CHECK_SETTLED,
          ),
        ),
      );
    }),
  overdue: () => Effect.succeed([]),
};
