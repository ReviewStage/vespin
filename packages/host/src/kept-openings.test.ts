import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import {
  PRODUCT_PLATFORM,
  type ProductClientPlatform,
  type ProductEvent,
  type ProductKeptOpenFailure,
} from "@repo/features/analytics";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { recordingHttpClient } from "@repo/wire/testing";
import { Cause, Deferred, Effect, Layer, Stream } from "effect";
import { hostAssemblyLayer } from "./compose-host.js";
import { DEVICE_KEPT_KINDS } from "./device-stored.js";
import { hostStandingLayer } from "./effect/host.js";
import { PlatformEventCapture } from "./effect/seams.js";
import { type KeptOpening, KeptOpenings, keptOpenFailureOf } from "./kept-openings.js";
import { localCopy } from "./local-copy.js";
import { LocalDatabaseDriver, type LocalDatabaseDriverSeam } from "./local-database.js";
import { sqliteBackend } from "./local-sqlite.js";
import { accountDatabaseAt } from "./node/node-sqlite-driver.js";
import { fixedAccountSource } from "./testing/fixed-account-source.js";
import { machineOver } from "./testing/host-machine.js";
import { localPlatform } from "./testing/local-store.js";

const ACCOUNT = "account-1";

const OPENED: KeptOpening = { kept_opened: "opened" };

const RESET: KeptOpening = { kept_opened: "failed", failure_reason: "corrupt", fallback: "reset" };

const inMemory = (reason: ProductKeptOpenFailure): KeptOpening => ({
  kept_opened: "failed",
  failure_reason: reason,
  fallback: "memory",
});

const keepingInbox = (
  changed: (driver: LocalDatabaseDriverSeam) => Partial<LocalDatabaseDriverSeam> = () => ({}),
) =>
  Layer.effect(
    LocalDatabaseDriver,
    Effect.map(LocalDatabaseDriver, (node) => {
      assert.ok(node.collections);
      const driver = { ...node, collections: { ...node.collections, kept: DEVICE_KEPT_KINDS } };

      return { ...driver, ...changed(driver) };
    }),
  ).pipe(Layer.provideMerge(localPlatform));

const oneFile = keepingInbox(() => ({
  account: { chosen: () => Promise.resolve(true), open: accountDatabaseAt },
}));

const openedOn = (root: string, driver: ReturnType<typeof keepingInbox>) =>
  Effect.gen(function* () {
    const openings: KeptOpening[] = [];
    const local = yield* localCopy(yield* sqliteBackend(root));

    yield* local
      .open(ACCOUNT, { kept: () => [], moves: Stream.empty, restored: () => Effect.void })
      .pipe(Effect.provideService(KeptOpenings, (opening) => void openings.push(opening)));
    yield* local.store.settled ?? Effect.void;

    return openings;
  }).pipe(Effect.scoped, Effect.provide(driver));

it.live("counts one open of the desktop's kept store, in separate files and in one", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* openedOn(yield* temporaryDirectoryScoped(), keepingInbox()), [OPENED]);
    assert.deepEqual(yield* openedOn(yield* temporaryDirectoryScoped(), oneFile), [OPENED]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("counts a desktop store that did not open by its reason, kept in memory instead", () =>
  Effect.gen(function* () {
    const unopened = yield* openedOn(
      yield* temporaryDirectoryScoped(),
      keepingInbox(({ collections }) => ({
        collections: {
          kept: DEVICE_KEPT_KINDS,
          ...collections,
          open: () => Promise.reject(new Error("database is locked")),
        },
      })),
    );

    const unplaced = yield* openedOn(
      yield* temporaryDirectoryScoped(),
      keepingInbox(() => ({
        open: () => {
          throw new Error("database or disk is full");
        },
      })),
    );

    assert.deepEqual([unopened, unplaced], [[inMemory("lock_held")], [inMemory("quota")]]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("counts a corrupt desktop database's reset, then the open of the fresh one", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    yield* openedOn(root, oneFile);
    writeFileSync(
      join(root, "accounts", ACCOUNT, "account.sqlite"),
      "not a database at all ".repeat(400),
    );

    assert.deepEqual(yield* openedOn(root, oneFile), [RESET, OPENED]);
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);

it.live("names each failure from a closed list, whatever its words say", () =>
  Effect.gen(function* () {
    const timedOut = yield* Effect.flip(Effect.timeout(Effect.never, "1 millis"));
    assert.ok(Cause.isTimeoutError(timedOut));

    const inWorker = (workerErrorName: string, message = "failed") =>
      Object.assign(new Error(message), { workerErrorName });

    assert.deepEqual(
      [
        timedOut,
        new DOMException("timed out", "TimeoutError"),
        inWorker("NoModificationAllowedError"),
        inWorker("Error", "unable to open database file: NoModificationAllowedError: held"),
        new Error("database is locked"),
        new Error("file is not a database"),
        new Error("wrapped", { cause: new Error("database disk image is malformed") }),
        new DOMException("full", "QuotaExceededError"),
        new Error("database or disk is full"),
        new Error("/state/accounts/user-dana/collections.sqlite"),
        undefined,
      ].map(keptOpenFailureOf),
      [
        "timeout",
        "timeout",
        "lock_held",
        "lock_held",
        "lock_held",
        "corrupt",
        "corrupt",
        "quota",
        "quota",
        "other",
        "other",
      ],
    );
  }),
);

const SIGNED_IN: AccountSnapshot & { readonly id: string } = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: ACCOUNT,
  email: "dana@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

it.live("a built host counts its open only while usage is shared, and leaves iOS to its app", () =>
  Effect.gen(function* () {
    const hosted = Effect.fnUntraced(function* (
      platform: ProductClientPlatform,
      usageData: boolean,
    ) {
      const stateRoot = yield* temporaryDirectoryScoped();
      writeFileSync(join(stateRoot, "settings.json"), JSON.stringify({ version: 2, usageData }));

      const captured: ProductEvent[] = [];
      const opened = yield* Deferred.make<void>();
      const service = recordingHttpClient(() => new Response(null, { status: 503 }));

      const driver = keepingInbox(({ collections }) => ({
        collections: {
          kept: DEVICE_KEPT_KINDS,
          ...collections,
          open: () => {
            setTimeout(() => Deferred.doneUnsafe(opened, Effect.void), 50);

            return Promise.reject(new Error("file is not a database"));
          },
        },
      }));

      yield* Layer.build(
        hostStandingLayer.pipe(
          Layer.provideMerge(hostAssemblyLayer([])),
          Layer.provide(
            Layer.mergeAll(
              machineOver(stateRoot, { service: service.layer, platform }),
              fixedAccountSource({ account: SIGNED_IN }),
              driver,
              Layer.succeed(PlatformEventCapture, (event) => void captured.push(event)),
            ),
          ),
        ),
      );
      yield* Deferred.await(opened);

      return captured.flatMap(({ name, properties }) => (name === "kept:open" ? [properties] : []));
    }, Effect.scoped);

    assert.deepEqual(
      yield* Effect.all([
        hosted(PRODUCT_PLATFORM.DESKTOP, true),
        hosted(PRODUCT_PLATFORM.WEB, true),
        hosted(PRODUCT_PLATFORM.DESKTOP, false),
        hosted(PRODUCT_PLATFORM.IOS, true),
      ]),
      [[inMemory("corrupt")], [inMemory("corrupt")], [], []],
    );
  }).pipe(Effect.scoped, Effect.provide(localPlatform)),
);
