import { agentAttachmentsSchema } from "@repo/features/agent-wire";
import { composerDraftPlaceSchema } from "@repo/features/composer-draft-wire";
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

export const keptDraftFilesSchema = Schema.Struct({
  place: composerDraftPlaceSchema,
  files: agentAttachmentsSchema,
  updatedAt: Schema.Number,
});

export type KeptDraftFiles = typeof keptDraftFilesSchema.Type;

export const keptUndeliveredFilesSchema = Schema.Struct({
  key: Schema.String,
  files: agentAttachmentsSchema,
  at: Schema.Number,
});

export type KeptUndeliveredFiles = typeof keptUndeliveredFilesSchema.Type;

export interface KeptStore<Kept> {
  readonly write: (key: string, kept: Kept | undefined) => void;
  readonly read: () => readonly Kept[];
  readonly forget: () => void;
}

export interface DraftStores {
  readonly words: KeptStore<KeptDraftWords>;
  readonly files: KeptStore<KeptDraftFiles>;
  readonly undelivered: KeptStore<KeptUndeliveredFiles>;
}

const NO_STORE = { write: () => undefined, read: () => [], forget: () => undefined };

export const NO_DRAFT_STORES: DraftStores = {
  words: NO_STORE,
  files: NO_STORE,
  undelivered: NO_STORE,
};

let stores = NO_DRAFT_STORES;

export function draftStores(): DraftStores {
  return stores;
}

export function keepDraftsIn(next: DraftStores): void {
  stores = next;
}

export function listedDraftsKept(): (drafts: readonly ListedComposerDraft[]) => void {
  let kept: ReadonlyMap<string, ListedComposerDraft> = new Map();

  return (drafts) => {
    const listed = new Map(drafts.map((draft) => [draft.placeKey, draft]));

    for (const placeKey of kept.keys()) {
      if (!listed.has(placeKey)) stores.words.write(placeKey, undefined);
    }

    for (const [placeKey, draft] of listed) {
      if (!Equal.equals(kept.get(placeKey), draft)) stores.words.write(placeKey, draft);
    }

    kept = listed;
  };
}
