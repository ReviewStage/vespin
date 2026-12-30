import { selectAccountId } from "@repo/host/app-state-reads";

import { Option, Schema } from "effect";
import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useSyncExternalStore } from "react";
import {
  followDraftsAccount,
  forgetDraftsAccount,
  restoreDrafts,
} from "./agents/composer-drafts.js";
import { useAppState } from "./host/use-app-state.js";
import { restoreUndeliveredFiles } from "./inbox/undelivered.js";
import { clearInboxDrafts } from "./inbox/use-thread-answer.js";
import {
  type DraftStores,
  draftStores,
  type KeptStore,
  keptDraftFilesSchema,
  keptDraftWordsSchema,
  keptUndeliveredFilesSchema,
} from "./kept-draft-files.js";
import { hearLaunchPhases, LAUNCH_PHASE, launchPhaseNoted } from "./launch-phases.js";

const ROOT = {
  WORDS: "draft-words",
  FILES: "draft-files",
  UNDELIVERED: "undelivered-files",
} as const;

type Root = (typeof ROOT)[keyof typeof ROOT];

const SUFFIX = ".json";

const KEEP_FAILED = "A draft was not kept on the device.";

let queue: Promise<void> = Promise.resolve();

function failed(cause: unknown): void {
  console.error(KEEP_FAILED, cause);
}

function inTurn<Done>(work: () => Promise<Done> | Done): Promise<Done> {
  const done = queue.then(work);
  queue = done.then(() => undefined, failed);

  return done;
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

    if (!folder.exists) {
      await moveCachedDraftFiles();
      folder.create({ intermediates: true, idempotent: true });
    }

    await file.write(encode(kept));
  };

  const forgetOthers = (): void => {
    if (!root.exists) return;

    for (const entry of root.list()) {
      if (entry.name !== folder.name) entry.delete();
    }
  };

  const readAll = async (): Promise<readonly Kept[]> => {
    try {
      forgetOthers();
    } catch (cause: unknown) {
      failed(cause);
    }

    if (!folder.exists) return [];

    const read = await Promise.all(
      folder.list().map(async (entry) => {
        if (!(entry instanceof File)) return [];

        try {
          return Option.toArray(decode(await entry.text()));
        } catch (cause: unknown) {
          failed(cause);

          return [];
        }
      }),
    );

    return read.flat();
  };

  return {
    write: (key: string, kept: Kept | undefined): void => {
      const queued = waiting.has(key);
      waiting.set(key, kept);

      if (!queued) void inTurn(() => written(key));
    },
    read: () => inTurn(readAll),
    forget: (): void => {
      void inTurn(() => {
        if (root.exists) root.delete();
      });
    },
  };
}

function deviceDraftStores(accountId: string): DraftStores {
  return {
    words: deviceFolder(ROOT.WORDS, accountId, keptDraftWordsSchema),
    files: deviceFolder(ROOT.FILES, accountId, keptDraftFilesSchema),
    undelivered: deviceFolder(ROOT.UNDELIVERED, accountId, keptUndeliveredFilesSchema),
  };
}

async function moveCachedDraftFiles(): Promise<void> {
  const cached = new Directory(Paths.cache, ROOT.FILES);
  const kept = new Directory(Paths.document, ROOT.FILES);

  try {
    if (cached.exists && !kept.exists) await cached.move(kept);
  } catch (cause: unknown) {
    failed(cause);
  }
}

function idle(): Promise<void> {
  return new Promise((resolve) => {
    requestIdleCallback(() => resolve());
  });
}

let keptFor: string | undefined;

let unread: DraftStores | undefined;

function keepDraftsOf(accountId: string): void {
  if (accountId === keptFor) return;

  if (keptFor !== undefined) clearInboxDrafts();
  keptFor = accountId;
  unread = deviceDraftStores(accountId);
  followDraftsAccount(accountId, unread);
}

async function restoreDraftsOf(accountId: string): Promise<void> {
  const stores = unread;

  if (stores === undefined) return;
  unread = undefined;
  await idle();

  if (draftStores() !== stores) return;
  void inTurn(moveCachedDraftFiles);

  const [undelivered] = await Promise.all([stores.undelivered.read(), restoreDrafts(stores, idle)]);

  if (draftStores() === stores) restoreUndeliveredFiles(accountId, undelivered);
}

function forgetDraftsOf(): void {
  if (keptFor === undefined) return;
  keptFor = undefined;
  unread = undefined;
  forgetDraftsAccount();
}

export function useKeptDrafts(signedIn: boolean): void {
  const accountId = useAppState(selectAccountId);

  const drawn = useSyncExternalStore(hearLaunchPhases, () =>
    launchPhaseNoted(LAUNCH_PHASE.FIRST_FRAME),
  );

  if (!signedIn) forgetDraftsOf();
  else if (accountId !== undefined) keepDraftsOf(accountId);

  useEffect(() => {
    if (drawn && signedIn && accountId !== undefined) restoreDraftsOf(accountId).catch(failed);
  }, [drawn, signedIn, accountId]);
}
