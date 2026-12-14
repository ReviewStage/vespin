import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { selectAccountId } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { Option, Schema } from "effect";
import { Directory, File, Paths } from "expo-file-system";
import { useEffect } from "react";
import { restoreKeptPictures } from "./agents/composer-drafts.js";
import { appStateQuery } from "./host/app-state-query.js";
import { restoreKeptInboxFiles } from "./inbox/use-thread-answer.js";
import {
  type DraftFilesKeeper,
  type KeptDraftFiles,
  keepDraftFilesWith,
  keptDraftFilesSchema,
  readKeptDraftFiles,
} from "./kept-draft-files.js";
import { heldPictureOf } from "./use-attached-pictures.js";

const ROOT = "draft-files";

const SUFFIX = ".json";

const keptText = Schema.fromJsonString(keptDraftFilesSchema);

const encodeKept = Schema.encodeSync(keptText);

const decodeKept = Schema.decodeUnknownOption(keptText);

const KEEP_FAILED = "A draft's files were not kept on the device.";

let queue: Promise<void> = Promise.resolve();

function inTurn(work: () => Promise<void> | void): void {
  queue = queue.then(work).catch((cause: unknown) => console.error(KEEP_FAILED, cause));
}

function rootFolder(): Directory {
  return new Directory(Paths.document, ROOT);
}

function accountFolder(accountId: string): Directory {
  return new Directory(rootFolder(), encodeURIComponent(accountId));
}

function keptFile(folder: Directory, kept: KeptDraftFiles): File {
  return new File(folder, `${encodeURIComponent(composerDraftPlaceKey(kept.place))}${SUFFIX}`);
}

function forgetOthers(folder: Directory): void {
  const root = rootFolder();

  if (!root.exists) return;

  for (const entry of root.list()) {
    if (entry.name !== folder.name) entry.delete();
  }
}

function deviceDraftFiles(accountId: string): DraftFilesKeeper {
  const folder = accountFolder(accountId);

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
        forgetOthers(folder);

        if (!folder.exists) return [];

        return folder
          .list()
          .flatMap((entry) =>
            entry instanceof File ? Option.toArray(decodeKept(entry.textSync())) : [],
          );
      } catch (cause: unknown) {
        console.error(KEEP_FAILED, cause);

        return [];
      }
    },
    forget: () =>
      inTurn(() => {
        const root = rootFolder();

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

export function useKeptDraftFiles(signedIn: boolean): void {
  const accountId = useQuery({ ...appStateQuery, select: selectAccountId }).data;

  useEffect(() => {
    if (!signedIn || accountId === undefined) return;
    keepDraftFilesWith(deviceDraftFiles(accountId));

    for (const kept of readKeptDraftFiles()) restore(kept);
  }, [signedIn, accountId]);
}
