import {
  CHECK_SUMMARY,
  type CheckSummary,
  type PullRequestMerging,
  REVIEW_DECISION,
  type ReviewDecision,
} from "@repo/features/agent-wire";
import { MERGE_METHOD, type MergeMethod } from "@repo/features/pull-request-write-wire";
import type { GitHubFailure } from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import type { GitHubBearer } from "./github-app.js";

export const MERGING_FIELDS = `mergeCommitAllowed
    squashMergeAllowed
    rebaseMergeAllowed
    autoMergeAllowed
    pullRequest(number: $number) {
      headRefOid
      isMergeQueueEnabled
      mergeQueueEntry { position }
      autoMergeRequest { mergeMethod }
      reviewDecision
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }`;

const MERGING_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    ${MERGING_FIELDS}
  }
}`;

export const MergingFieldsSchema = Schema.Struct({
  mergeCommitAllowed: Schema.Boolean,
  squashMergeAllowed: Schema.Boolean,
  rebaseMergeAllowed: Schema.Boolean,
  autoMergeAllowed: Schema.Boolean,
  pullRequest: Schema.NullOr(
    Schema.Struct({
      headRefOid: Schema.String,
      isMergeQueueEnabled: Schema.Boolean,
      mergeQueueEntry: Schema.NullOr(Schema.Struct({ position: Schema.Number })),
      autoMergeRequest: Schema.NullOr(Schema.Struct({ mergeMethod: Schema.NullOr(Schema.String) })),
      reviewDecision: Schema.NullOr(Schema.String),
      commits: Schema.Struct({
        nodes: Schema.Array(
          Schema.Struct({
            commit: Schema.Struct({
              statusCheckRollup: Schema.NullOr(Schema.Struct({ state: Schema.String })),
            }),
          }),
        ),
      }),
    }),
  ),
});

const MergingAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(MergingFieldsSchema),
});

const GITHUB_MERGE_METHOD = new Map<string, MergeMethod>([
  ["MERGE", MERGE_METHOD.MERGE],
  ["SQUASH", MERGE_METHOD.SQUASH],
  ["REBASE", MERGE_METHOD.REBASE],
]);

const GITHUB_REVIEW_DECISION = new Map<string, ReviewDecision>([
  ["APPROVED", REVIEW_DECISION.APPROVED],
  ["CHANGES_REQUESTED", REVIEW_DECISION.CHANGES_REQUESTED],
  ["REVIEW_REQUIRED", REVIEW_DECISION.REVIEW_REQUIRED],
]);

const GITHUB_ROLLUP = new Map<string, CheckSummary>([
  ["SUCCESS", CHECK_SUMMARY.PASSING],
  ["PENDING", CHECK_SUMMARY.PENDING],
  ["EXPECTED", CHECK_SUMMARY.PENDING],
  ["FAILURE", CHECK_SUMMARY.FAILING],
  ["ERROR", CHECK_SUMMARY.FAILING],
]);

export function mergingOf(
  repository: typeof MergingFieldsSchema.Type | null,
): Option.Option<PullRequestMerging> {
  const pull = repository?.pullRequest;

  if (repository === null || pull === null || pull === undefined) return Option.none();

  const methods = [
    ...(repository.mergeCommitAllowed ? [MERGE_METHOD.MERGE] : []),
    ...(repository.squashMergeAllowed ? [MERGE_METHOD.SQUASH] : []),
    ...(repository.rebaseMergeAllowed ? [MERGE_METHOD.REBASE] : []),
  ];

  const rollup = pull.commits.nodes[0]?.commit.statusCheckRollup?.state;

  return Option.some({
    methods,
    autoMergeAllowed: repository.autoMergeAllowed,
    queue: pull.isMergeQueueEnabled,
    queued: pull.mergeQueueEntry === null ? null : { position: pull.mergeQueueEntry.position },
    autoMerge:
      pull.autoMergeRequest === null
        ? null
        : { method: GITHUB_MERGE_METHOD.get(pull.autoMergeRequest.mergeMethod ?? "") ?? null },
    headSha: pull.headRefOid,
    review: GITHUB_REVIEW_DECISION.get(pull.reviewDecision ?? "") ?? null,
    checks:
      rollup === undefined ? CHECK_SUMMARY.NONE : (GITHUB_ROLLUP.get(rollup) ?? CHECK_SUMMARY.NONE),
  });
}

export const pullRequestMerging = /* @__PURE__ */ Effect.fn("web/pullRequestMerging")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.fn.Return<Option.Option<PullRequestMerging>, GitHubFailure> {
  const { owner, repo: name } = repositoryParts(fullName);

  const answer = yield* bearer.client.graphql(
    MERGING_QUERY,
    { owner, name, number },
    MergingAnswerSchema,
  );

  return mergingOf(answer.repository);
});

export const PULL_REQUEST_QUEUED_OPERATION = "PullRequestQueued";

const QUEUED_QUERY = `query ${PULL_REQUEST_QUEUED_OPERATION}($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      mergeQueueEntry { position }
    }
  }
}`;

const QueuedAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          mergeQueueEntry: Schema.NullOr(Schema.Struct({ position: Schema.Number })),
        }),
      ),
    }),
  ),
});

export const pullRequestQueued = /* @__PURE__ */ Effect.fn("web/pullRequestQueued")(function* (
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.fn.Return<boolean, GitHubFailure> {
  const { owner, repo: name } = repositoryParts(fullName);

  const answer = yield* bearer.client.graphql(
    QUEUED_QUERY,
    { owner, name, number },
    QueuedAnswerSchema,
  );

  return (answer.repository?.pullRequest?.mergeQueueEntry ?? null) !== null;
});

const PULL_REQUEST_AUTO_MERGE_OPERATION = "PullRequestAutoMerge";

const AUTO_MERGE_QUERY = `query ${PULL_REQUEST_AUTO_MERGE_OPERATION}($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      autoMergeRequest { mergeMethod }
      mergeQueueEntry { position }
      reviewThreads(first: 100) { nodes { isResolved } }
    }
  }
}`;

const AutoMergeAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          autoMergeRequest: Schema.optionalKey(
            Schema.NullOr(Schema.Struct({ mergeMethod: Schema.NullOr(Schema.String) })),
          ),
          mergeQueueEntry: Schema.optionalKey(
            Schema.NullOr(Schema.Struct({ position: Schema.Number })),
          ),
          reviewThreads: Schema.optionalKey(
            Schema.NullOr(
              Schema.Struct({
                nodes: Schema.Array(Schema.NullOr(Schema.Struct({ isResolved: Schema.Boolean }))),
              }),
            ),
          ),
        }),
      ),
    }),
  ),
});

export interface AutoMergeHold {
  readonly armed: boolean;
  readonly queued: boolean;
  readonly unresolvedThreads: number;
}

export const pullRequestAutoMergeHold = /* @__PURE__ */ Effect.fn("web/pullRequestAutoMergeHold")(
  function* (
    bearer: GitHubBearer,
    fullName: string,
    number: number,
  ): Effect.fn.Return<AutoMergeHold, GitHubFailure> {
    const { owner, repo: name } = repositoryParts(fullName);

    const answer = yield* bearer.client.graphql(
      AUTO_MERGE_QUERY,
      { owner, name, number },
      AutoMergeAnswerSchema,
    );

    const pull = answer.repository?.pullRequest;

    const queued = (pull?.mergeQueueEntry ?? null) !== null;
    const armed = queued || (pull?.autoMergeRequest ?? null) !== null;

    const unresolvedThreads =
      armed && !queued
        ? (pull?.reviewThreads?.nodes ?? []).filter((thread) => thread?.isResolved === false).length
        : 0;

    return { armed, queued, unresolvedThreads };
  },
);

export const MERGE_STATE_STATUS = {
  CLEAN: "CLEAN",
} as const;

const PULL_REQUEST_QUEUE_STANDING_OPERATION = "PullRequestQueueStanding";

const QUEUE_STANDING_QUERY = `query ${PULL_REQUEST_QUEUE_STANDING_OPERATION}($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      id
      state
      headRefName
      headRefOid
      mergeStateStatus
      autoMergeRequest { mergeMethod }
      mergeQueueEntry { position }
    }
  }
}`;

const QueueStandingAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      pullRequest: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          state: Schema.String,
          headRefName: Schema.String,
          headRefOid: Schema.String,
          mergeStateStatus: Schema.String,
          autoMergeRequest: Schema.NullOr(
            Schema.Struct({ mergeMethod: Schema.NullOr(Schema.String) }),
          ),
          mergeQueueEntry: Schema.NullOr(Schema.Struct({ position: Schema.Number })),
        }),
      ),
    }),
  ),
});

export interface QueueStanding {
  readonly id: string;
  readonly open: boolean;
  readonly headBranch: string;
  readonly headSha: string;
  readonly mergeStateStatus: string;
  readonly armed: boolean;
  readonly queued: boolean;
}

export const pullRequestQueueStanding = /* @__PURE__ */ Effect.fn("web/pullRequestQueueStanding")(
  function* (
    bearer: GitHubBearer,
    fullName: string,
    number: number,
  ): Effect.fn.Return<Option.Option<QueueStanding>, GitHubFailure> {
    const { owner, repo: name } = repositoryParts(fullName);

    const answer = yield* bearer.client.graphql(
      QUEUE_STANDING_QUERY,
      { owner, name, number },
      QueueStandingAnswerSchema,
    );

    const pull = answer.repository?.pullRequest;

    if (pull === null || pull === undefined) return Option.none();

    return Option.some({
      id: pull.id,
      open: pull.state === "OPEN",
      headBranch: pull.headRefName,
      headSha: pull.headRefOid,
      mergeStateStatus: pull.mergeStateStatus,
      armed: pull.autoMergeRequest !== null,
      queued: pull.mergeQueueEntry !== null,
    });
  },
);

const ENQUEUE_MUTATION = `mutation EnqueuePullRequest($pullRequestId: ID!, $expectedHeadOid: GitObjectID!) {
  enqueuePullRequest(input: { pullRequestId: $pullRequestId, expectedHeadOid: $expectedHeadOid }) {
    mergeQueueEntry { position }
  }
}`;

const EnqueueAnswerSchema = Schema.Struct({
  enqueuePullRequest: Schema.NullOr(
    Schema.Struct({
      mergeQueueEntry: Schema.NullOr(Schema.Struct({ position: Schema.Number })),
    }),
  ),
});

export const enqueuePullRequest = /* @__PURE__ */ Effect.fn("web/enqueuePullRequest")(function* (
  bearer: GitHubBearer,
  pullRequestId: string,
  expectedHeadOid: string,
): Effect.fn.Return<Option.Option<number>, GitHubFailure> {
  const answer = yield* bearer.client.graphql(
    ENQUEUE_MUTATION,
    { pullRequestId, expectedHeadOid },
    EnqueueAnswerSchema,
  );

  return Option.fromNullishOr(answer.enqueuePullRequest?.mergeQueueEntry?.position);
});
