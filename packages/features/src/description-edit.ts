import { literalsReadingUnknown } from "@repo/wire";
import { applyPatch, structuredPatch } from "diff";
import { Schema as EffectSchema } from "effect";
import { descriptionCommentAnchorsSchema } from "./description-comment-wire.js";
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

export type DescriptionEditOutcome =
  | { readonly applied: string }
  | { readonly conflict: { readonly current: string } };

function patchLines(text: string): string {
  return `${text}\n`;
}

function rebased(base: string, value: string, current: string): string | undefined {
  const patch = structuredPatch("", "", patchLines(base), patchLines(value), "", "");
  const applied = applyPatch(patchLines(current), patch);

  if (applied === false) return undefined;

  return applied.endsWith("\n") ? applied.slice(0, -1) : applied;
}

export function applyDocumentEdit(
  current: string,
  edit: DescriptionEditRequest,
): DescriptionEditOutcome {
  const { base, value } = edit.description;

  if (current === base) return { applied: value };

  if (edit.exactBase === true) return { conflict: { current } };
  const next = value === "" ? undefined : rebased(base, value, current);

  return next === undefined ? { conflict: { current } } : { applied: next };
}
