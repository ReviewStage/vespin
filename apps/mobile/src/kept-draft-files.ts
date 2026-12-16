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

export const keptUndeliveredFilesSchema = Schema.Struct({
  key: Schema.String,
  files: agentAttachmentsSchema,
  at: Schema.Number,
});

export type KeptUndeliveredFiles = typeof keptUndeliveredFilesSchema.Type;

export interface UndeliveredFilesKeeper {
  readonly keep: (kept: KeptUndeliveredFiles) => void;
  readonly read: () => readonly KeptUndeliveredFiles[];
  readonly forget: () => void;
}

const NO_UNDELIVERED_KEEPER: UndeliveredFilesKeeper = {
  keep: () => undefined,
  read: () => [],
  forget: () => undefined,
};

let undeliveredKeeper = NO_UNDELIVERED_KEEPER;

export function keepUndeliveredFilesWith(next: UndeliveredFilesKeeper): void {
  undeliveredKeeper = next;
}

export function stopKeepingUndeliveredFiles(): void {
  undeliveredKeeper = NO_UNDELIVERED_KEEPER;
}

export function keepUndeliveredFiles(
  key: string,
  files: readonly AgentAttachment[],
  at: number,
): void {
  undeliveredKeeper.keep({ key, files, at });
}

export function readKeptUndeliveredFiles(): readonly KeptUndeliveredFiles[] {
  return undeliveredKeeper.read();
}

export function forgetKeptUndeliveredFiles(): void {
  undeliveredKeeper.forget();
}
