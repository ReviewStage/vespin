import { Effect, Exit, Scope } from "effect";
import { TestClock } from "effect/testing";
import { OPFS_DISK } from "../../../../apps/web/src/app/web-kept-collections.js";
import { webLocalStore } from "../../../../apps/web/src/app/web-local-store.js";
import { DEVICE_KEPT_KINDS } from "../../../../packages/host/src/sync-switches.js";
import { HOUSEKEEPING, housekeepingOf } from "./housekeeping.js";
import { type Counts, filled, type Relaunched, relaunched } from "./launch.js";
import { sqlCalls, TIMED_DISK } from "./timed-disk.js";

const asked = new URLSearchParams(location.search);

const backend = () =>
  webLocalStore({
    databases: indexedDB,
    keyRange: IDBKeyRange,
    locks: navigator.locks,
    kept: DEVICE_KEPT_KINDS,
    disk: asked.has("untimed") ? OPFS_DISK : TIMED_DISK,
  });

const fill = Effect.gen(function* () {
  const scope = yield* Scope.make();

  const counts = yield* Scope.provide(scope)(
    filled(backend(), Number(asked.get("tasks") ?? 300), Number(asked.get("agents") ?? 600)),
  ).pipe(Effect.provide(TestClock.layer()));

  yield* Scope.close(scope, Exit.void);

  return counts;
});

const relaunch = Scope.make().pipe(
  Effect.flatMap((scope) =>
    Scope.provide(scope)(
      relaunched(
        backend(),
        { mark: (name) => performance.mark(name), now: () => performance.now() },
        housekeepingOf(asked.get("housekeeping")) ?? HOUSEKEEPING.AFTER_LIST,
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
  Effect.runPromise(asked.get("phase") === "fill" ? fill : relaunch).then(launched, failed);
};

Object.assign(window, { launch: go });
