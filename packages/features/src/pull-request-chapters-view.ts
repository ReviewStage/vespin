import { pullRequestChaptersContract } from "./contract/pull-request-chapters.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const PULL_REQUEST_CHAPTERS_RENAMES = {
  [HOSTED_API_ERROR.UNAVAILABLE]: HOSTED_API_ERROR.UNAVAILABLE,
} as const;

export const PULL_REQUEST_CHAPTERS_CALL_FAILURE = failureSetOf(
  { generate: pullRequestChaptersContract.generate },
  { as: PULL_REQUEST_CHAPTERS_RENAMES },
);

export const pullRequestChaptersAnswerViewSchema = answerView(
  pullRequestChaptersContract.generate,
  {
    as: PULL_REQUEST_CHAPTERS_RENAMES,
  },
);

export type PullRequestChaptersAnswerView = typeof pullRequestChaptersAnswerViewSchema.Type;
