import { Schema as EffectSchema } from "effect";
import { composerDraftInstantSchema, composerDraftPlaceKeySchema } from "./composer-draft-clear.js";
import type { composerDraftPutRequestSchema } from "./composer-draft-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export type ComposerDraftPutParams = typeof composerDraftPutRequestSchema.Type;

const composerDraftRemoveParamsSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  placeKey: composerDraftPlaceKeySchema,
  updatedAt: EffectSchema.optionalKey(composerDraftInstantSchema),
});

export type ComposerDraftRemoveParams = typeof composerDraftRemoveParamsSchema.Type;

const composerDraftFileParamsSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  fileId: EffectSchema.NonEmptyString,
});

export type ComposerDraftFileParams = typeof composerDraftFileParamsSchema.Type;
