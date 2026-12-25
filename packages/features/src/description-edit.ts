import type { DescriptionEditRequest } from "@repo/wire/tasks";
import { applyPatch, structuredPatch } from "diff";

export {
  DESCRIPTION_EDIT_REFUSAL,
  type DescriptionEditAnswer,
  type DescriptionEditConflict,
  type DescriptionEditRequest,
  type DescriptionEditValue,
  descriptionEditAnswerSchema,
  descriptionEditConflictSchema,
  descriptionEditRequestSchema,
} from "@repo/wire/tasks";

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
