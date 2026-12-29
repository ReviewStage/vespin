import { agentAttachmentsSchema } from "@repo/features/agent-wire";
import { withLocalAttachmentMarkers } from "@repo/features/composer-draft-sync";
import {
  type ComposerDraftPlace,
  composerDraftPlaceKey,
  composerDraftPlaceSchema,
} from "@repo/features/composer-draft-wire";
import { INBOX_REPLY, inboxFormValueSchema } from "@repo/features/inbox-wire";
import {
  DRAFT_PLACE,
  type DraftPlace,
  type DraftStorage,
  decodeDraftPlace,
  encodeDraftPlace,
  type StoredDraft,
} from "@repo/host/composer-drafts";
import { LiteDebouncer } from "@tanstack/pacer-lite/lite-debouncer";
import { Option, Schema } from "effect";
import { AppState } from "react-native";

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

let keptFor: string | undefined;

let entries: readonly StoredDraft[] = [];

let files: readonly KeptDraftFiles[] = [];

export function draftStores(): DraftStores {
  return stores;
}

export function isDevicePlace(place: DraftPlace): place is ComposerDraftPlace {
  return place.kind === DRAFT_PLACE.AGENT || place.kind === DRAFT_PLACE.INBOX;
}

function draftsRead(accountId: string, words: readonly KeptDraftWords[]): readonly StoredDraft[] {
  const wordsAt = new Map(words.map((kept) => [composerDraftPlaceKey(kept.place), kept]));
  const filesAt = new Map(files.map((kept) => [composerDraftPlaceKey(kept.place), kept]));

  const drafts = [...new Set([...filesAt.keys(), ...wordsAt.keys()])].flatMap(
    (key): readonly (StoredDraft & { readonly updatedAt: number })[] => {
      const worded = wordsAt.get(key);
      const filed = filesAt.get(key);
      const kept = worded ?? filed;

      if (kept === undefined) return [];

      return [
        {
          ...picksRead(worded),
          accountId,
          place: kept.place,
          text: withLocalAttachmentMarkers(
            worded?.text ?? "",
            (filed?.files ?? []).map((file) => file.name),
          ),
          updatedAt: Math.max(worded?.updatedAt ?? 0, filed?.updatedAt ?? 0),
        },
      ];
    },
  );

  return drafts.toSorted((one, other) => one.updatedAt - other.updatedAt);
}

function picksRead(
  kept: KeptDraftWords | undefined,
): Pick<StoredDraft, "choices" | "values" | "steps" | "press" | "revision"> {
  if (kept === undefined) return {};
  const { choices, values, steps, press, revision } = kept;

  return {
    choices,
    values,
    ...(steps === undefined ? undefined : { steps }),
    ...(press === undefined ? undefined : { press }),
    ...(revision === undefined ? undefined : { revision }),
  };
}

export function keepDraftsIn(accountId: string, next: DraftStores): void {
  stores = next;
  keptFor = accountId;
  const words = next.words.read();
  files = next.files.read();
  entries = draftsRead(accountId, words);
}

export function forgetDraftsKept(): void {
  stores.words.forget();
  stores.files.forget();
  stores.undelivered.forget();
  stores = NO_DRAFT_STORES;
  keptFor = undefined;
  files = [];
}

function wordsByKey(from: readonly StoredDraft[]): ReadonlyMap<string, KeptDraftWords> {
  return new Map(
    from.flatMap(({ accountId, place, choices = [], values = [], updatedAt = 0, ...draft }) => {
      if (accountId !== keptFor || !isDevicePlace(place)) return [];
      const { text, steps, press, revision } = draft;

      return [
        [
          composerDraftPlaceKey(place),
          { place, text, choices, values, steps, press, revision, updatedAt },
        ] as const,
      ];
    }),
  );
}

function writeEntries(next: readonly StoredDraft[]): boolean {
  const standing = new Set(entries);
  const kept = wordsByKey(next);

  for (const key of wordsByKey(entries).keys()) {
    if (!kept.has(key)) stores.words.write(key, undefined);
  }

  for (const [key, words] of wordsByKey(next.filter((entry) => !standing.has(entry)))) {
    stores.words.write(key, words);
  }

  entries = next;

  return true;
}

export const DEVICE_DRAFT_STORAGE: DraftStorage = {
  words: { read: () => entries, write: writeEntries },
  files: {
    keep: async (owner, { place: text, files: held, updatedAt = 0 }) => {
      const place = Option.getOrUndefined(decodeDraftPlace(text));

      if (owner !== keptFor || place === undefined || !isDevicePlace(place)) return true;
      stores.files.write(
        composerDraftPlaceKey(place),
        held.length === 0 ? undefined : { place, files: held, updatedAt },
      );

      return true;
    },
    read: (owner) => {
      if (owner !== keptFor) return [];
      const read = files;
      files = [];

      return read.map((kept) => ({
        place: encodeDraftPlace(kept.place),
        files: kept.files,
        alone: true,
      }));
    },
    forget: async (owner) => {
      if (owner === keptFor) stores.files.forget();

      return true;
    },
    move: async () => true,
  },
  wordsOutliveSignOut: false,
  rest: (pauseMs, land) => {
    let leaving: { readonly remove: () => void } | undefined;

    const rested = () => {
      leaving?.remove();
      leaving = undefined;
    };

    const pause = new LiteDebouncer(
      () => {
        rested();
        land();
      },
      { wait: pauseMs },
    );

    return {
      aim: () => {
        leaving ??= AppState.addEventListener("change", (state) => {
          if (state === "inactive" || state === "background") pause.flush();
        });
        pause.maybeExecute();
      },
      stop: () => {
        rested();
        pause.cancel();
      },
    };
  },
};
