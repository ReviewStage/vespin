import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";
import { descriptionCommentAnchorsSchema } from "./description-comment-anchors.js";
import { descriptionLastEditSchema, TASK_BOUNDS, taskSchema, taskTxidSchema } from "./task-wire.js";

const DESCRIPTION_TEXT = EffectSchema.String.check(
  EffectSchema.isMaxLength(TASK_BOUNDS.MAX_BODY_CHARS),
);

export const descriptionEditRequestSchema = EffectSchema.Struct({
  description: EffectSchema.Struct({ base: DESCRIPTION_TEXT, value: DESCRIPTION_TEXT }),
  comments: EffectSchema.optionalKey(descriptionCommentAnchorsSchema),
  exactBase: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type DescriptionEditRequest = typeof descriptionEditRequestSchema.Type;

const descriptionEditValueSchema = DESCRIPTION_TEXT;

export type DescriptionEditValue = typeof descriptionEditValueSchema.Type;

export const descriptionEditConflictSchema = EffectSchema.Struct({
  current: descriptionEditValueSchema,
  by: EffectSchema.optionalKey(descriptionLastEditSchema),
});

export type DescriptionEditConflict = typeof descriptionEditConflictSchema.Type;

export const DESCRIPTION_EDIT_REFUSAL = {
  TOO_LONG: "too-long",
} as const;

export const descriptionEditAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ task: taskSchema, txid: EffectSchema.optionalKey(taskTxidSchema) }),
  EffectSchema.Struct({ conflict: descriptionEditConflictSchema }),
  EffectSchema.Struct({
    refused: literalsReadingUnknown(
      Object.values(DESCRIPTION_EDIT_REFUSAL),
      DESCRIPTION_EDIT_REFUSAL.TOO_LONG,
    ),
  }),
]);

export type DescriptionEditAnswer = typeof descriptionEditAnswerSchema.Type;
