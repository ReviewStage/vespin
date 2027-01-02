import { EXCESS_KEYS } from "@repo/wire";
import { Option, Schema } from "effect";
import { type DraftStorage, type StoredDraft, storedDraftSchema } from "../composer-drafts.js";
import { readText, writeText } from "./browser-text.js";
import { forgetDraftFiles, keepDraftFiles, moveDraftFiles, readDraftFiles } from "./draft-files.js";

const STORAGE_KEY = "app.composerDrafts";

export function isDraftWordsKey(key: string | null): boolean {
  return key === STORAGE_KEY;
}

const decodeEntries = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.Unknown)),
);

const decodeEntry = Schema.decodeUnknownOption(storedDraftSchema, {
  onExcessProperty: EXCESS_KEYS.REFUSE,
});

const encodeEntry = Schema.encodeSync(storedDraftSchema);

const entryTexts = new WeakMap<StoredDraft, string>();

function entryText(entry: StoredDraft): string {
  const known = entryTexts.get(entry);

  if (known !== undefined) return known;
  const text = JSON.stringify(encodeEntry(entry));
  entryTexts.set(entry, text);

  return text;
}

interface WordsRead {
  readonly text: string | null;
  readonly entries: readonly StoredDraft[];
}

function decoded(text: string | null): WordsRead {
  const entries =
    text === null
      ? []
      : Option.getOrElse(decodeEntries(text), () => []).flatMap((entry) =>
          Option.toArray(decodeEntry(entry)),
        );

  return { text, entries };
}

function browserWords(): DraftStorage["words"] {
  let last = decoded(null);

  return {
    read: () => {
      const text = readText(STORAGE_KEY);

      if (text !== last.text) last = decoded(text);

      return last.entries;
    },
    write: (entries) => {
      const text = `[${entries.map(entryText).join(",")}]`;

      if (!writeText(STORAGE_KEY, text)) return false;
      last = { text, entries };

      return true;
    },
  };
}

export function browserDraftStorage(rest: DraftStorage["rest"]): DraftStorage {
  return {
    words: browserWords(),
    files: {
      keep: (owner, { place, files, alone }) => keepDraftFiles(owner, place, files, alone),
      read: readDraftFiles,
      forget: forgetDraftFiles,
      move: moveDraftFiles,
    },
    wordsOutliveSignOut: true,
    rest,
  };
}
