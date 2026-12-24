import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { recordReviewMilestone } from "@repo/database/models/agent-milestones";
import { hasAgentOnHead, listAgentsOnPullRequest } from "@repo/database/models/agent-store";
import { REVIEW_STATE } from "@repo/features/agent-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { Effect, Predicate } from "effect";
import { decodeGitHubDelivery } from "./github-delivery.js";
import { GITHUB_WEBHOOK_EVENT } from "./github-webhook-event.js";
import { GITHUB_REVIEW_STATE } from "./pull-requests.js";

const MILESTONE_ACTION = { SUBMITTED: "submitted", CREATED: "created" } as const;

const AGENTS_PER_REVIEW = 10;

interface ChecksStarted {
  readonly repository: string;
  readonly branches: readonly string[];
  readonly sha: string;
}

export const checksStartedOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  event: string,
  payload: UnparsedWireValue,
): Effect.fn.Return<ChecksStarted | undefined> {
  if (event !== GITHUB_WEBHOOK_EVENT.CHECK_RUN) return undefined;
  const read = yield* decodeGitHubDelivery(event, payload);

  if (read === undefined || read.action !== MILESTONE_ACTION.CREATED) return undefined;
  const { repository, check_run: run } = read;

  const branches = [
    run.check_suite?.head_branch,
    ...run.pull_requests.map((pullRequest) => pullRequest.head?.ref),
  ].filter(Predicate.isString);

  return { repository: repository.full_name, branches: [...new Set(branches)], sha: run.head_sha };
});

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
  if (event !== GITHUB_WEBHOOK_EVENT.PULL_REQUEST_REVIEW) return;
  const read = yield* decodeGitHubDelivery(event, payload);

  if (read === undefined || read.action !== MILESTONE_ACTION.SUBMITTED) return;
  const { repository, sender, review, pull_request: pullRequest } = read;

  if (sender === undefined || review === undefined) return;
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
      at: new Date(review.submitted_at ?? now),
    },
  );
});
