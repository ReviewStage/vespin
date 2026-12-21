import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { recordReviewMilestone } from "@repo/database/models/agent-milestones";
import { hasAgentOnHead, listAgentsOnPullRequest } from "@repo/database/models/agent-store";
import { REVIEW_STATE } from "@repo/features/agent-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { Effect, Predicate, Result, Schema } from "effect";
import { readDelivery } from "../triggers/trigger-source.js";
import { GITHUB_REVIEW_STATE } from "./pull-requests.js";

const MILESTONE_EVENT = { REVIEW: "pull_request_review", CHECK_RUN: "check_run" } as const;

const MILESTONE_ACTION = { SUBMITTED: "submitted", CREATED: "created" } as const;

const AGENTS_PER_REVIEW = 10;

const LoginSchema = Schema.Struct({ login: Schema.String });

const ReviewSchema = Schema.Struct({
  action: Schema.Literal(MILESTONE_ACTION.SUBMITTED),
  repository: Schema.Struct({ full_name: Schema.String }),
  sender: LoginSchema,
  review: Schema.Struct({
    id: Schema.Number,
    state: Schema.String,
    submitted_at: Schema.NullOr(Schema.DateFromString),
  }),
  pull_request: Schema.Struct({
    number: Schema.Int,
    user: Schema.optionalKey(Schema.NullOr(LoginSchema)),
  }),
});

const CheckRunCreatedSchema = Schema.Struct({
  action: Schema.Literal(MILESTONE_ACTION.CREATED),
  repository: Schema.Struct({ full_name: Schema.String }),
  check_run: Schema.Struct({
    head_sha: Schema.String,
    check_suite: Schema.optionalKey(
      Schema.Struct({ head_branch: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
    ),
    pull_requests: Schema.Array(
      Schema.Struct({ head: Schema.optionalKey(Schema.Struct({ ref: Schema.String })) }),
    ),
  }),
});

interface ChecksStarted {
  readonly repository: string;
  readonly branches: readonly string[];
  readonly sha: string;
}

export function checksStartedOf(
  event: string,
  payload: UnparsedWireValue,
): ChecksStarted | undefined {
  if (event !== MILESTONE_EVENT.CHECK_RUN) return undefined;
  const read = readDelivery(CheckRunCreatedSchema, payload);

  if (Result.isFailure(read)) return undefined;
  const { repository, check_run: run } = read.success;

  const branches = [
    run.check_suite?.head_branch,
    ...run.pull_requests.map((pullRequest) => pullRequest.head?.ref),
  ].filter(Predicate.isString);

  return { repository: repository.full_name, branches: [...new Set(branches)], sha: run.head_sha };
}

export function checksRunAgain({
  repository,
  branches,
  sha,
}: ChecksStarted): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return hasAgentOnHead(repository, branches, sha, { unarchivedOnly: true, failingOnly: true });
}

export const reviewRecorded = /* @__PURE__ */ Effect.fnUntraced(function* (
  event: string,
  payload: UnparsedWireValue,
  appLogin: string | undefined,
  now: number,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  if (event !== MILESTONE_EVENT.REVIEW) return;
  const read = readDelivery(ReviewSchema, payload);

  if (Result.isFailure(read)) return;
  const { repository, sender, review, pull_request: pullRequest } = read.success;
  const state = GITHUB_REVIEW_STATE.get(review.state.toUpperCase());

  if (state === undefined || sender.login === pullRequest.user?.login) return;

  if (state === REVIEW_STATE.COMMENTED && sender.login === appLogin) return;

  const agents = yield* listAgentsOnPullRequest(
    repository.full_name,
    pullRequest.number,
    AGENTS_PER_REVIEW,
    { unarchivedOnly: true },
  );

  yield* recordReviewMilestone(
    agents.map(({ agent }) => agent.id),
    {
      repository: repository.full_name,
      number: pullRequest.number,
      by: sender.login,
      review: state,
      reviewId: review.id,
      at: review.submitted_at ?? new Date(now),
    },
  );
});
