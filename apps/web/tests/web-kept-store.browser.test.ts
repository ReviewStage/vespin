import { it } from "@effect/vitest";
import { KEEPS_EVERY_KIND } from "@repo/host/local-database";
import { storeFreeFor, usableOpfsDisk, webLocalStore } from "@repo/host/web-store";
import { Effect } from "effect";
import { assert } from "vitest";
import { KEPT_TURN, keptTurnIds, type Turn } from "./support/kept-turns";

const keptTurnsAfterOpen = (accountId: string, taken: readonly Turn[]) =>
  Effect.scoped(
    Effect.gen(function* () {
      const disk = yield* Effect.promise(() =>
        usableOpfsDisk(navigator.storage, localStorage, (account) =>
          storeFreeFor(navigator.locks, account),
        ),
      );

      const store = webLocalStore({
        databases: indexedDB,
        keyRange: IDBKeyRange,
        locks: navigator.locks,
        kept: new Set([KEPT_TURN.name]),
        disk,
      });

      const opened = yield* store.open(accountId, KEEPS_EVERY_KIND);

      return yield* keptTurnIds(yield* opened.collections, taken);
    }),
  );

it.effect("keeps an account's rows in the browser's own OPFS store across a reload", () =>
  Effect.gen(function* () {
    const accountId = crypto.randomUUID();

    yield* keptTurnsAfterOpen(accountId, [{ id: "turn-1", text: "Ship it" }]);

    assert.deepEqual(yield* keptTurnsAfterOpen(accountId, []), ["turn-1"]);
  }),
);

const HOLDS_TEMPORARY_FOLDER = `onmessage = async () => {
  const root = await navigator.storage.getDirectory();
  const folder = await root.getDirectoryHandle(".ahp-departed", { create: true });
  const file = await folder.getFileHandle("0.tmp", { create: true });
  self.handle = await file.createSyncAccessHandle();
  postMessage("held");
}`;

const departedTabFolderHeld = Effect.acquireRelease(
  Effect.promise(async () => {
    const source = URL.createObjectURL(new Blob([HOLDS_TEMPORARY_FOLDER]));
    const worker = new Worker(source);

    await new Promise((resolve, reject) => {
      worker.onmessage = resolve;
      worker.onerror = reject;
      worker.postMessage(undefined);
    });

    URL.revokeObjectURL(source);

    return worker;
  }),
  (worker) => Effect.sync(() => worker.terminate()),
);

it.effect("opens while a departed tab's temporary folder is unlocked but its files are open", () =>
  Effect.gen(function* () {
    yield* departedTabFolderHeld;

    assert.deepEqual(
      yield* keptTurnsAfterOpen(crypto.randomUUID(), [{ id: "turn-1", text: "Ship it" }]),
      ["turn-1"],
    );
  }).pipe(Effect.scoped),
);
