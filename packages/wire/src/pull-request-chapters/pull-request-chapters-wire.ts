import { Schema as EffectSchema } from "effect";
import { githubPullRequestNumberSchema } from "../github/github-repositories-wire.js";
import { literalsReadingUnknown } from "../lenient-read.js";

export const NO_CHAPTERS = { status: "none" } as const;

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
      chapters: EffectSchema.Struct({
        status: literalsReadingUnknown([NO_CHAPTERS.status], NO_CHAPTERS.status),
      }),
    }),
  ),
});

export type PullRequestChaptersAnswer = typeof pullRequestChaptersAnswerSchema.Type;
