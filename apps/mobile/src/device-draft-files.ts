import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { selectAccountId } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { Directory, File, Paths } from "expo-file-system";
import {
  clearAgentDrafts,
  restoreKeptDraft,
  restoreKeptPictures,
} from "./agents/composer-drafts.js";
import { appStateQuery } from "./host/app-state-query.js";
import { restoreKeptInboxDraft, restoreKeptInboxFiles } from "./inbox/inbox-answers.js";
import { restoreUndeliveredFiles } from "./inbox/undelivered.js";
import { clearInboxDrafts } from "./inbox/use-thread-answer.js";
import {
  type DraftStores,
  draftStores,
  type KeptDraftFiles,
  type KeptDraftWords,
  type KeptStore,
  keepDraftsIn,
  keptDraftFilesSchema,
  keptDraftWordsSchema,
  keptUndeliveredFilesSchema,
  NO_DRAFT_STORES,
} from "./kept-draft-files.js";
import { heldPictureOf } from "./use-attached-pictures.js";

const ROOT = {
  WORDS: "draft-words",
  FILES: "draft-files",
  UNDELIVERED: "undelivered-files",
} as const;

type Root = (typeof ROOT)[keyof typeof ROOT];

const SUFFIX = ".json";

const KEEP_FAILED = "A draft was not kept on the device.";

let queue: Promise<void> = Promise.resolve();

function inTurn(work: () => Promise<void> | void): void {
  queue = queue.then(work).catch((cause: unknown) => console.error(KEEP_FAILED, cause));
}

function deviceFolder<Kept>(
  name: Root,
  accountId: string,
  schema: Schema.Codec<Kept, unknown>,
): KeptStore<Kept> {
  const root = new Directory(Paths.document, name);
  const folder = new Directory(root, encodeURIComponent(accountId));
  const text = Schema.fromJsonString(schema);
  const encode = Schema.encodeSync(text);
  const decode = Schema.decodeUnknownOption(text);
  const waiting = new Map<string, Kept | undefined>();

  const written = async (key: string): Promise<void> => {
    const kept = waiting.get(key);
    waiting.delete(key);
    const file = new File(folder, `${encodeURIComponent(key)}${SUFFIX}`);

    if (kept === undefined) {
      if (file.exists) file.delete();

      return;
    }

    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    await file.write(encode(kept));
  };

  const forgetOthers = (): void => {
    if (!root.exists) return;

    for (const entry of root.list()) {
      if (entry.name !== folder.name) entry.delete();
    }
  };

  return {
    write: (key: string, kept: Kept | undefined): void => {
      const queued = waiting.has(key);
      waiting.set(key, kept);

      if (!queued) inTurn(() => written(key));
    },
    read: (): readonly Kept[] => {
      try {
        forgetOthers();
      } catch (cause: unknown) {
        console.error(KEEP_FAILED, cause);
      }

      if (!folder.exists) return [];

      return folder.list().flatMap((entry) => {
        if (!(entry instanceof File)) return [];

        try {
          return Option.toArray(decode(entry.textSync()));
        } catch (cause: unknown) {
          console.error(KEEP_FAILED, cause);

          return [];
        }
      });
    },
    forget: (): void =>
      inTurn(() => {
        if (root.exists) root.delete();
      }),
  };
}

function deviceDraftStores(accountId: string): DraftStores {
  return {
    words: deviceFolder(ROOT.WORDS, accountId, keptDraftWordsSchema),
    files: deviceFolder(ROOT.FILES, accountId, keptDraftFilesSchema),
    undelivered: deviceFolder(ROOT.UNDELIVERED, accountId, keptUndeliveredFilesSchema),
  };
}

function moveCachedDraftFiles(): void {
  const cached = new Directory(Paths.cache, ROOT.FILES);
  const kept = new Directory(Paths.document, ROOT.FILES);

  try {
    if (cached.exists && !kept.exists) cached.moveSync(kept);
  } catch (cause: unknown) {
    console.error(KEEP_FAILED, cause);
  }
}

function restoreWords(kept: KeptDraftWords): void {
  if (kept.place.kind === COMPOSER_DRAFT_PLACE.INBOX)
    restoreKeptInboxDraft(kept.place, kept, heldPictureOf);
  else restoreKeptDraft(kept.place, kept);
}

function restoreFiles({ place, files, updatedAt }: KeptDraftFiles): void {
  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX)
    restoreKeptInboxFiles(place, files, updatedAt, heldPictureOf);
  else restoreKeptPictures(place.agentId, place.thread, files.map(heldPictureOf), updatedAt);
}

let keptFor: string | undefined;

function keepDraftsOf(owner: string | undefined, signedIn: boolean): void {
  if (owner === keptFor) return;

  if (keptFor !== undefined && !signedIn) {
    const { words, files, undelivered } = draftStores();
    words.forget();
    files.forget();
    undelivered.forget();
  }

  if (keptFor !== undefined && owner !== undefined) {
    clearAgentDrafts();
    clearInboxDrafts();
  }

  keptFor = owner;

  if (owner === undefined) {
    keepDraftsIn(NO_DRAFT_STORES);

    return;
  }

  moveCachedDraftFiles();
  const stores = deviceDraftStores(owner);
  keepDraftsIn(stores);

  for (const kept of stores.words.read()) restoreWords(kept);

  for (const kept of stores.files.read()) restoreFiles(kept);
  restoreUndeliveredFiles(owner, stores.undelivered.read());
}

export function useKeptDrafts(signedIn: boolean): void {
  const accountId = useQuery({ ...appStateQuery, select: selectAccountId }).data;
  keepDraftsOf(signedIn ? accountId : undefined, signedIn);
}
