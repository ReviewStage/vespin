import { type AgentAttachment, agentAttachmentsSchema } from "@repo/features/agent-wire";
import {
  type ComposerDraftPlace,
  composerDraftPlaceSchema,
} from "@repo/features/composer-draft-wire";
import type { ListedComposerDraft } from "@repo/features/drafts-sent-model";
import { INBOX_REPLY, inboxFormValueSchema } from "@repo/features/inbox-wire";
import { Equal, Schema } from "effect";

export const keptDraftWordsSchema = Schema.Struct({
  place: composerDraftPlaceSchema,
  text: Schema.String,
  choices: Schema.Array(Schema.String),
  values: Schema.Array(inboxFormValueSchema),
  steps: Schema.optional(Schema.Array(Schema.Number)),
  press: Schema.optional(Schema.Literals(Object.values(INBOX_REPLY))),
  revision: Schema.optional(Schema.Number),
  updatedAt: Schema.Number,
});

export type KeptDraftWords = typeof keptDraftWordsSchema.Type;

export interface DraftWordsKeeper {
  readonly keep: (kept: KeptDraftWords) => void;
  readonly drop: (place: ComposerDraftPlace) => void;
  readonly read: () => readonly KeptDraftWords[];
  readonly forget: () => void;
}

const NO_WORDS_KEEPER: DraftWordsKeeper = {
  keep: () => undefined,
  drop: () => undefined,
  read: () => [],
  forget: () => undefined,
};

let wordsKeeper = NO_WORDS_KEEPER;

export function keepDraftWordsWith(next: DraftWordsKeeper): void {
  wordsKeeper = next;
}

export function stopKeepingDraftWords(): void {
  wordsKeeper = NO_WORDS_KEEPER;
}

export function readKeptDraftWords(): readonly KeptDraftWords[] {
  return wordsKeeper.read();
}

export function forgetKeptDraftWords(): void {
  wordsKeeper.forget();
}

export function listedDraftsKept(): (drafts: readonly ListedComposerDraft[]) => void {
  let kept: ReadonlyMap<string, ListedComposerDraft> = new Map();

  return (drafts) => {
    const listed = new Map(drafts.map((draft) => [draft.placeKey, draft]));

    for (const [placeKey, draft] of kept) {
      if (!listed.has(placeKey)) wordsKeeper.drop(draft.place);
    }

    for (const [placeKey, draft] of listed) {
      if (!Equal.equals(kept.get(placeKey), draft)) wordsKeeper.keep(draft);
    }

    kept = listed;
  };
}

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
