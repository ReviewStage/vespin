import { type AgentAttachment, agentAttachmentsSchema } from "@repo/features/agent-wire";
import { composerDraftPlaceSchema } from "@repo/features/composer-draft-wire";
import { Schema } from "effect";

export const keptDraftFilesSchema = Schema.Struct({
  place: composerDraftPlaceSchema,
  files: agentAttachmentsSchema,
  updatedAt: Schema.Number,
});

export type KeptDraftFiles = typeof keptDraftFilesSchema.Type;

export interface DraftFilesKeeper {
  readonly keep: (kept: KeptDraftFiles) => void;
  readonly read: () => readonly KeptDraftFiles[];
  readonly forget: () => void;
}

const NO_KEEPER: DraftFilesKeeper = {
  keep: () => undefined,
  read: () => [],
  forget: () => undefined,
};

let keeper = NO_KEEPER;

export function keepDraftFilesWith(next: DraftFilesKeeper): void {
  keeper = next;
}

export function stopKeepingDraftFiles(): void {
  keeper = NO_KEEPER;
}

export function keepDraftFiles(
  place: KeptDraftFiles["place"],
  files: readonly AgentAttachment[],
  updatedAt: number,
): void {
  keeper.keep({ place, files, updatedAt });
}

export function readKeptDraftFiles(): readonly KeptDraftFiles[] {
  return keeper.read();
}

export function forgetKeptDraftFiles(): void {
  keeper.forget();
}
