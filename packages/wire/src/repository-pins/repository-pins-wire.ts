import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { githubRepositoryFullNameSchema } from "../github-repository.js";

export const repositoryPinSchema = EffectSchema.Struct({
  repository: githubRepositoryFullNameSchema,
  pinnedAt: countedNumber,
});

export type RepositoryPin = typeof repositoryPinSchema.Type;

export const REPOSITORY_PIN_BOUNDS = {
  MAX_PINS: 50,
} as const;

export const repositoryPinsAnswerSchema = EffectSchema.Struct({
  pins: EffectSchema.Array(repositoryPinSchema),
});

export const repositoryPinsWrittenSchema = EffectSchema.Struct({
  ...repositoryPinsAnswerSchema.fields,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type RepositoryPinsWritten = typeof repositoryPinsWrittenSchema.Type;

export const repositoryPinRequestSchema = EffectSchema.Struct({
  repository: githubRepositoryFullNameSchema,
  pinned: EffectSchema.Boolean,
});
