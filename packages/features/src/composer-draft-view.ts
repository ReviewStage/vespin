import { Schema as EffectSchema } from "effect";
import {
  composerDraftInstantSchema,
  composerDraftPlaceKeySchema,
  composerDraftPutRequestSchema,
} from "./composer-draft-wire.js";
import { composerDraftsContract } from "./contract/composer-drafts.js";
import { answerView } from "./hosted-failure.js";
import { workspaceIdSchema } from "./task-wire.js";

export const composerDraftPutParamsSchema = composerDraftPutRequestSchema;

export type ComposerDraftPutParams = typeof composerDraftPutParamsSchema.Type;

export const composerDraftRemoveParamsSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  placeKey: composerDraftPlaceKeySchema,
  updatedAt: EffectSchema.optionalKey(composerDraftInstantSchema),
});

export type ComposerDraftRemoveParams = typeof composerDraftRemoveParamsSchema.Type;

export const composerDraftWrittenViewSchema = answerView(composerDraftsContract.put);

export type ComposerDraftWrittenView = typeof composerDraftWrittenViewSchema.Type;

export const composerDraftRemovedViewSchema = answerView(composerDraftsContract.remove);

export type ComposerDraftRemovedView = typeof composerDraftRemovedViewSchema.Type;
