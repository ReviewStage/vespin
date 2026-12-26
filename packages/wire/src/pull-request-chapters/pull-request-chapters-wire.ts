import { Schema as EffectSchema } from "effect";
import { modelApiProviderSchema } from "../agents/model-provider.js";
import { countedNumber } from "../counted-number.js";
import { githubPullRequestNumberSchema } from "../github/github-repositories-wire.js";
import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
} from "../lenient-read.js";
import { chapterReadSchema } from "./chapter.js";

export const PULL_REQUEST_CHAPTERS_STATE = {
  NONE: "none",
  GENERATING: "generating",
  FAILED: "failed",
  READY: "ready",
} as const;

export const PULL_REQUEST_CHAPTERS_FAILURE_KIND = {
  TOO_LARGE: "too_large",
  TIMEOUT: "timeout",
  MODEL_REFUSED: "model_refused",
  INVALID_ANSWER: "invalid_answer",
  UNEXPECTED: "unexpected",
} as const;

const commitSchema = EffectSchema.NonEmptyString;

const generationCommits = { headSha: commitSchema, baseSha: commitSchema };

const pullRequestChaptersStateSchema = EffectSchema.Union([
  EffectSchema.Struct({ status: EffectSchema.Literal(PULL_REQUEST_CHAPTERS_STATE.NONE) }),
  EffectSchema.Struct({
    status: EffectSchema.Literal(PULL_REQUEST_CHAPTERS_STATE.GENERATING),
    ...generationCommits,
    startedAt: countedNumber,
  }),
  EffectSchema.Struct({
    status: EffectSchema.Literal(PULL_REQUEST_CHAPTERS_STATE.FAILED),
    ...generationCommits,
    failureKind: literalsReadingUnknown(
      Object.values(PULL_REQUEST_CHAPTERS_FAILURE_KIND),
      PULL_REQUEST_CHAPTERS_FAILURE_KIND.UNEXPECTED,
    ),
  }),
  EffectSchema.Struct({
    status: EffectSchema.Literal(PULL_REQUEST_CHAPTERS_STATE.READY),
    ...generationCommits,
    model: EffectSchema.NonEmptyString,
    chapters: EffectSchema.Array(chapterReadSchema),
  }),
]);

export type PullRequestChaptersState = typeof pullRequestChaptersStateSchema.Type;

export const chaptersRunsOnSchema = EffectSchema.Struct({
  provider: itemKind(modelApiProviderSchema),
  model: EffectSchema.NonEmptyString,
});

export type ChaptersRunsOn = typeof chaptersRunsOnSchema.Type;

export const pullRequestChaptersRequestSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  number: EffectSchema.optionalKey(EffectSchema.String),
});

export const pullRequestChaptersReadRequestSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  number: EffectSchema.String,
});

export const pullRequestChaptersAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      number: githubPullRequestNumberSchema,
      generatable: EffectSchema.Boolean,
      runsOn: optionalReadingUnknown(chaptersRunsOnSchema),
      runsOnChoices: EffectSchema.optionalKey(arrayReadingKnown(chaptersRunsOnSchema)),
      chapters: readingUnknownAs(pullRequestChaptersStateSchema, {
        status: PULL_REQUEST_CHAPTERS_STATE.NONE,
      }),
    }),
  ),
});

export type PullRequestChaptersAnswer = typeof pullRequestChaptersAnswerSchema.Type;
