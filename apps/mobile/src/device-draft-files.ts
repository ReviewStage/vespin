import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { selectAccountId } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { Directory, File, Paths } from "expo-file-system";
import { restoreKeptPictures } from "./agents/composer-drafts.js";
import { appStateQuery } from "./host/app-state-query.js";
import { restoreUndeliveredFiles } from "./inbox/undelivered.js";
import { restoreKeptInboxFiles } from "./inbox/use-thread-answer.js";
import {
  type DraftFilesKeeper,
  forgetKeptDraftFiles,
  forgetKeptUndeliveredFiles,
  type KeptDraftFiles,
  type KeptUndeliveredFiles,
  keepDraftFilesWith,
  keepUndeliveredFilesWith,
  keptDraftFilesSchema,
  keptUndeliveredFilesSchema,
  readKeptDraftFiles,
  readKeptUndeliveredFiles,
  stopKeepingDraftFiles,
  stopKeepingUndeliveredFiles,
  type UndeliveredFilesKeeper,
} from "./kept-draft-files.js";
import { heldPictureOf } from "./use-attached-pictures.js";

const ROOT = "draft-files";

const UNDELIVERED_ROOT = "undelivered-files";

const SUFFIX = ".json";

const keptText = Schema.fromJsonString(keptDraftFilesSchema);

const encodeKept = Schema.encodeSync(keptText);

const decodeKept = Schema.decodeUnknownOption(keptText);

const keptUndeliveredText = Schema.fromJsonString(keptUndeliveredFilesSchema);

const encodeKeptUndelivered = Schema.encodeSync(keptUndeliveredText);

const decodeKeptUndelivered = Schema.decodeUnknownOption(keptUndeliveredText);

const KEEP_FAILED = "A draft's files were not kept on the device.";

let queue: Promise<void> = Promise.resolve();

function inTurn(work: () => Promise<void> | void): void {
  queue = queue.then(work).catch((cause: unknown) => console.error(KEEP_FAILED, cause));
}

function rootFolder(base: Directory, name: string): Directory {
  return new Directory(base, name);
}

function accountFolder(base: Directory, rootName: string, accountId: string): Directory {
  return new Directory(rootFolder(base, rootName), encodeURIComponent(accountId));
}

function keptFile(folder: Directory, kept: KeptDraftFiles): File {
  return new File(folder, `${encodeURIComponent(composerDraftPlaceKey(kept.place))}${SUFFIX}`);
}

function keptUndeliveredFile(folder: Directory, key: string): File {
  return new File(folder, `${encodeURIComponent(key)}${SUFFIX}`);
}

function forgetOthers(base: Directory, rootName: string, folder: Directory): void {
  const root = rootFolder(base, rootName);

  if (!root.exists) return;

  for (const entry of root.list()) {
    if (entry.name !== folder.name) entry.delete();
  }
}

function deviceDraftFiles(accountId: string): DraftFilesKeeper {
  const folder = accountFolder(Paths.cache, ROOT, accountId);

  return {
    keep: (kept) =>
      inTurn(async () => {
        const file = keptFile(folder, kept);

        if (kept.files.length === 0) {
          if (file.exists) file.delete();

          return;
        }

        if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
        await file.write(encodeKept(kept));
      }),
    read: () => {
      try {
        forgetOthers(Paths.cache, ROOT, folder);
      } catch (cause: unknown) {
        console.error(KEEP_FAILED, cause);
      }

      if (!folder.exists) return [];

      return folder.list().flatMap((entry) => {
        if (!(entry instanceof File)) return [];

        try {
          return Option.toArray(decodeKept(entry.textSync()));
        } catch (cause: unknown) {
          console.error(KEEP_FAILED, cause);

          return [];
        }
      });
    },
    forget: () =>
      inTurn(() => {
        const root = rootFolder(Paths.cache, ROOT);

        if (root.exists) root.delete();
      }),
  };
}

function deviceUndeliveredFiles(accountId: string): UndeliveredFilesKeeper {
  const folder = accountFolder(Paths.document, UNDELIVERED_ROOT, accountId);

  return {
    keep: (kept: KeptUndeliveredFiles) =>
      inTurn(async () => {
        const file = keptUndeliveredFile(folder, kept.key);

        if (kept.files.length === 0) {
          if (file.exists) file.delete();

          return;
        }

        if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
        await file.write(encodeKeptUndelivered(kept));
      }),
    read: () => {
      try {
        forgetOthers(Paths.document, UNDELIVERED_ROOT, folder);
      } catch (cause: unknown) {
        console.error(KEEP_FAILED, cause);
      }

      if (!folder.exists) return [];

      return folder.list().flatMap((entry) => {
        if (!(entry instanceof File)) return [];

        try {
          return Option.toArray(decodeKeptUndelivered(entry.textSync()));
        } catch (cause: unknown) {
          console.error(KEEP_FAILED, cause);

          return [];
        }
      });
    },
    forget: () =>
      inTurn(() => {
        const root = rootFolder(Paths.document, UNDELIVERED_ROOT);

        if (root.exists) root.delete();
      }),
  };
}

function restore(kept: KeptDraftFiles): void {
  const { place, files, updatedAt } = kept;

  if (place.kind === COMPOSER_DRAFT_PLACE.INBOX) {
    restoreKeptInboxFiles(place, files, updatedAt);

    return;
  }

  restoreKeptPictures(place.agentId, place.thread, files.map(heldPictureOf), updatedAt);
}

let keptFor: string | undefined;

function keepFilesOf(owner: string | undefined, signedIn: boolean): void {
  if (owner === keptFor) return;

  if (keptFor !== undefined && !signedIn) {
    forgetKeptDraftFiles();
    forgetKeptUndeliveredFiles();
  }

  keptFor = owner;

  if (owner === undefined) {
    stopKeepingDraftFiles();
    stopKeepingUndeliveredFiles();

    return;
  }

  keepDraftFilesWith(deviceDraftFiles(owner));
  keepUndeliveredFilesWith(deviceUndeliveredFiles(owner));

  for (const kept of readKeptDraftFiles()) restore(kept);
  restoreUndeliveredFiles(owner, readKeptUndeliveredFiles());
}

export function useKeptDraftFiles(signedIn: boolean): void {
  const accountId = useQuery({ ...appStateQuery, select: selectAccountId }).data;
  keepFilesOf(signedIn ? accountId : undefined, signedIn);
}
