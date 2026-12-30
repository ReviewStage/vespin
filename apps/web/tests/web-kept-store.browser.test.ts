import { it } from "@effect/vitest";
import { sentryReporterLayer } from "@repo/features/sentry-reporting";
import { storeFreeFor, usableOpfsDisk, webLocalStore } from "@repo/host/web-store";
import type {} from "@vitest/browser-playwright";
import { Effect } from "effect";
import { assert } from "vitest";
import { cdp } from "vitest/browser";
import { KEPT_TURN, keptTurnIds, type Turn } from "./support/kept-turns";

const keptCollections = Effect.fnUntraced(function* (accountId: string) {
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

  const opened = yield* store.open(accountId);

  return yield* opened.collections;
});

const keptTurnsAfterOpen = (accountId: string, taken: readonly Turn[]) =>
  Effect.scoped(
    Effect.flatMap(keptCollections(accountId), (collections) => keptTurnIds(collections, taken)),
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

const pageHiddenThenRestored = Effect.sync(() => {
  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
});

it.effect("keeps rows written after the browser restores the page", () =>
  Effect.gen(function* () {
    const accountId = crypto.randomUUID();

    yield* Effect.scoped(
      Effect.gen(function* () {
        const collections = yield* keptCollections(accountId);
        yield* keptTurnIds(collections, [{ id: "turn-1", text: "Ship it" }]);
        yield* pageHiddenThenRestored;
        yield* keptTurnIds(collections, [{ id: "turn-2", text: "Ship it again" }]);
      }),
    );

    assert.deepEqual(yield* keptTurnsAfterOpen(accountId, []), ["turn-1", "turn-2"]);
  }),
);

const originQuota = (quota: { readonly quotaSize?: number }) =>
  Effect.promise(() =>
    cdp().send("Storage.overrideQuotaForOrigin", { origin: location.origin, ...quota }),
  );

it.effect("reports a write the browser had no room for as a warning", () =>
  Effect.gen(function* () {
    const levels: string[] = [];
    const collections = yield* keptCollections(crypto.randomUUID());
    yield* keptTurnIds(collections, [{ id: "turn-1", text: "Ship it" }]);
    yield* Effect.acquireRelease(originQuota({ quotaSize: 1 }), () => originQuota({}));

    yield* keptTurnIds(collections, [{ id: "turn-2", text: "Ship it again" }]).pipe(
      Effect.withErrorReporting,
      Effect.exit,
      Effect.provide(
        sentryReporterLayer({
          captureException: (_error, { captureContext }) => {
            levels.push(captureContext.level);

            return "";
          },
        }),
      ),
    );

    assert.deepEqual(levels, ["warning"]);
  }).pipe(Effect.scoped),
);
