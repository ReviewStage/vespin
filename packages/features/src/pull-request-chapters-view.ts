import { operationsContract } from "./contract/operations.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const PULL_REQUEST_CHAPTERS_RENAMES = {
  [HOSTED_API_ERROR.UNAVAILABLE]: HOSTED_API_ERROR.UNAVAILABLE,
} as const;

export const PULL_REQUEST_CHAPTERS_CALL_FAILURE = failureSetOf(
  { generate: operationsContract.pullRequestChapters.generate },
  { as: PULL_REQUEST_CHAPTERS_RENAMES },
);

export const pullRequestChaptersAnswerViewSchema = answerView(
  operationsContract.pullRequestChapters.generate,
  {
    as: PULL_REQUEST_CHAPTERS_RENAMES,
  },
);

export type PullRequestChaptersAnswerView = typeof pullRequestChaptersAnswerViewSchema.Type;
