import { Effect, Exit, Scope } from "effect";
import { TestClock } from "effect/testing";
import { DEVICE_KEPT_KINDS } from "../../../../packages/host/src/device-stored.js";
import {
  accountDatabaseChosen,
  chooseAccountDatabase,
  earlyDisk,
  opfsDisk,
} from "../../../../packages/host/src/web-store/web-kept-collections.js";
import {
  storeFreeFor,
  webLocalStore,
} from "../../../../packages/host/src/web-store/web-local-store.js";
import { HOUSEKEEPING, housekeepingOf } from "./housekeeping.js";
import { type Counts, filled, type Relaunched, relaunched } from "./launch.js";
import { sqlCalls, TIMED_RAW } from "./timed-disk.js";

const asked = new URLSearchParams(location.search);

const free = (accountId: string) => storeFreeFor(navigator.locks, accountId);

chooseAccountDatabase(localStorage, asked.has("account"));

const backend = () =>
  webLocalStore({
    databases: indexedDB,
    keyRange: IDBKeyRange,
    locks: navigator.locks,
    kept: DEVICE_KEPT_KINDS,
    accountDatabase: accountDatabaseChosen(localStorage),
    disk: asked.has("untimed")
      ? opfsDisk(localStorage, free)
      : earlyDisk(TIMED_RAW, localStorage, { free, expire: () => undefined }),
  });

const fill = Effect.gen(function* () {
  const scope = yield* Scope.make();

  const counts = yield* Scope.provide(scope)(
    filled(backend(), Number(asked.get("tasks") ?? 300), Number(asked.get("agents") ?? 600)),
  ).pipe(Effect.provide(TestClock.layer()));

  yield* Scope.close(scope, Exit.void);

  return counts;
});

const relaunch = (store: ReturnType<typeof backend>) =>
  Scope.make().pipe(
    Effect.flatMap((scope) =>
      Scope.provide(scope)(
        relaunched(
          store,
          { mark: (name) => performance.mark(name), now: () => performance.now() },
          housekeepingOf(asked.get("housekeeping")) ?? HOUSEKEEPING.AFTER_LIST,
          asked.has("blocks"),
        ),
      ),
    ),
  );

const launched = (result: Counts | Relaunched) => {
  Object.assign(window, { launched: { result, sql: sqlCalls } });
};

const failed = (cause: Error) => {
  Object.assign(window, { launched: { failure: cause.stack ?? cause.message } });
};

const go = () => {
  if (asked.get("phase") === "fill") {
    Effect.runPromise(fill).then(launched, failed);

    return;
  }

  const store = backend();

  setTimeout(
    () => {
      Effect.runPromise(relaunch(store)).then(launched, failed);
    },
    Number(asked.get("boot") ?? 0),
  );
};

Object.assign(window, { launch: go });
