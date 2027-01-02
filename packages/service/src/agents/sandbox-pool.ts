import { type DatabaseServices, inTransaction, type StoreFailure } from "@repo/database/core/query";
import { readyBaseSnapshotFor } from "@repo/database/models/base-snapshots";
import {
  beginSandboxInPool,
  claimSandboxInPool,
  dropSandboxInPool,
  dropStaleSandboxesInPool,
  readySandboxInPool,
  returnSandboxToPool,
  type SandboxPool,
} from "@repo/database/models/sandbox-pool";
import { recordSandboxLeftBehind } from "@repo/database/models/sandbox-release-tombstones";
import {
  isStartLimited,
  type OpenedSandbox,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { Array as Arr, Config, Data, DateTime, Duration, Effect, Option, Predicate } from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { homeOf } from "./sandbox-home.js";
import { leftBehindRecorded } from "./sandbox-left-behind.js";

const POOL_SIZE_CONFIG = { BASE: "SANDBOX_POOL_SIZE", SEED: "SANDBOX_SEEDED_POOL_SIZE" } as const;

export const POOL_OF = { BASE: "base", SEED: "seed" } as const;

type PoolOf = (typeof POOL_OF)[keyof typeof POOL_OF];

const PRODUCTION_POOL_SIZE = 5;

const POOL_LABEL = "sandbox-pool-";

const POOL_TAGS = { purpose: "sandbox-pool" } as const;

const BUILDING_LIMIT = Duration.minutes(3);

const SEEDED_KEPT = Duration.hours(4);

const IMAGE_UNREAD = "the agents' image could not be read";

const HOLDER_GONE = "what asked for a pooled sandbox no longer needs one";

class PoolSlotLost extends Data.TaggedError("PoolSlotLost") {}

class PoolHolderGone extends Data.TaggedError("PoolHolderGone") {}

type HolderWrite = Effect.Effect<boolean, StoreFailure, DatabaseServices>;

export interface PoolHolder {
  readonly takes: (sandboxName: string) => HolderWrite;
  readonly returns: HolderWrite;
}

const basePoolSize = Config.all({
  asked: Config.option(Config.Int(POOL_SIZE_CONFIG.BASE)),
  deployment: Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
}).pipe(
  Effect.map(({ asked, deployment }) =>
    Option.getOrElse(asked, () =>
      Option.contains(deployment, DEPLOYMENT_ENVIRONMENT.PRODUCTION) ? PRODUCTION_POOL_SIZE : 0,
    ),
  ),
  Effect.catch((failure) =>
    Effect.as(Effect.logError(`${POOL_SIZE_CONFIG.BASE} was not read: ${failure.message}`), 0),
  ),
);

const seededPoolSize = Config.Int(POOL_SIZE_CONFIG.SEED).pipe(
  Config.withDefault(0),
  Effect.catch((failure) =>
    Effect.as(Effect.logError(`${POOL_SIZE_CONFIG.SEED} was not read: ${failure.message}`), 0),
  ),
);

const POOL_SIZE = {
  [POOL_OF.BASE]: basePoolSize,
  [POOL_OF.SEED]: seededPoolSize,
} satisfies Record<PoolOf, Effect.Effect<number>>;

const keepsPool = (api: SandboxService) =>
  api.capabilities.snapshot && api.capabilities.pause && api.pausedSavedAfter !== undefined;

const pooledDeleted = (api: SandboxService, name: string) =>
  api.delete(name).pipe(
    Effect.catch((failure) =>
      Effect.andThen(
        Effect.logWarning(`a pooled sandbox was not deleted: ${failure.message}`),
        recordSandboxLeftBehind(homeOf(api), name),
      ),
    ),
    Effect.catch(logStoreFailure),
  );

const pausedIntoPool = (api: SandboxService, id: string, sandbox: OpenedSandbox) =>
  api.pause(sandbox).pipe(
    Effect.andThen(readySandboxInPool(id, sandbox.name)),
    Effect.flatMap((kept) => (kept ? Effect.void : Effect.fail(new PoolSlotLost()))),
    Effect.onError(() => pooledDeleted(api, sandbox.name)),
  );

const slotFilled = (api: SandboxService, pool: SandboxPool, id: string) =>
  leftBehindRecorded(api)(
    api.create({
      label: `${POOL_LABEL}${id}`,
      from: { snapshotId: pool.snapshotId },
      tags: POOL_TAGS,
      env: {},
      lifetime: Duration.infinity,
    }),
  ).pipe(
    Effect.flatMap((sandbox) => pausedIntoPool(api, id, sandbox)),
    Effect.onError(() =>
      dropSandboxInPool(id).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
    ),
  );

const slotBegun = (pool: SandboxPool, size: number) =>
  Effect.flatMap(DateTime.nowAsDate, (now) => beginSandboxInPool(pool, size, now));

const refilled = Effect.fnUntraced(function* (
  api: SandboxService,
  pool: SandboxPool,
  size: number,
) {
  const slot = yield* slotBegun(pool, size);

  if (Option.isSome(slot)) yield* slotFilled(api, pool, slot.value);
});

const filled = Effect.fnUntraced(function* (api: SandboxService, pool: SandboxPool, size: number) {
  const begun = slotBegun(pool, size).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a sandbox pool's place was not taken: ${failure._tag}`),
        Option.none<string>(),
      ),
    ),
  );

  const slots = Arr.getSomes(yield* Effect.replicateEffect(begun, size));

  yield* Effect.forEach(
    slots,
    (id) =>
      slotFilled(api, pool, id).pipe(
        Effect.catch((failure) =>
          Effect.logWarning(`a pooled sandbox was not made: ${failure._tag}`),
        ),
      ),
    { concurrency: "unbounded", discard: true },
  );
});

const refilledLater = (api: SandboxService, pool: SandboxPool, size: number) =>
  afterResponse("a sandbox pool's refill", refilled(api, pool, size));

const heldOrGone = (write: HolderWrite) =>
  Effect.flatMap(write, (held) => (held ? Effect.void : Effect.fail(new PoolHolderGone())));

const claimedFor = (pool: SandboxPool, holder: PoolHolder | undefined) =>
  holder === undefined
    ? claimSandboxInPool(pool)
    : inTransaction(
        Effect.tap(
          claimSandboxInPool(pool),
          Option.match({
            onNone: () => Effect.void,
            onSome: (name) => heldOrGone(holder.takes(name)),
          }),
        ),
      );

const returnedToPool = (
  api: SandboxService,
  pool: SandboxPool,
  name: string,
  holder: PoolHolder | undefined,
) =>
  Effect.gen(function* () {
    const returned = returnSandboxToPool(pool, name, yield* DateTime.nowAsDate);

    yield* holder === undefined
      ? returned
      : inTransaction(Effect.andThen(heldOrGone(holder.returns), returned));
  }).pipe(
    Effect.catchTag("PoolHolderGone", () => pooledDeleted(api, name)),
    Effect.catch((failure) => Effect.andThen(logStoreFailure(failure), pooledDeleted(api, name))),
  );

const claimedAndResumed = Effect.fnUntraced(function* (
  api: SandboxService,
  pool: SandboxPool,
  holder: PoolHolder | undefined,
) {
  const claimed = yield* claimedFor(pool, holder);

  if (Option.isNone(claimed)) return undefined;
  const name = claimed.value;

  const resumed = yield* api
    .resume(name)
    .pipe(
      Effect.catch((failure) =>
        isStartLimited(failure)
          ? Effect.andThen(returnedToPool(api, pool, name, holder), Effect.fail(failure))
          : Effect.as(
              Effect.logWarning(`a pooled sandbox did not resume: ${failure.message}`),
              undefined,
            ),
      ),
    );

  if (resumed === undefined) {
    yield* afterResponse("a pooled sandbox's delete", pooledDeleted(api, name));
  }

  return resumed;
});

export const claimPooledSandbox = Effect.fnUntraced(function* <E, R>(
  api: SandboxService,
  snapshotId: string,
  coldCreate: Effect.Effect<OpenedSandbox, E, R>,
  of: PoolOf = POOL_OF.BASE,
  holder?: PoolHolder,
): Effect.fn.Return<OpenedSandbox, E | SandboxUnavailable, R | DatabaseServices> {
  const size = keepsPool(api) ? yield* POOL_SIZE[of] : 0;

  if (size <= 0) return yield* coldCreate;
  const pool = { ...homeOf(api), snapshotId };

  const pooled = yield* claimedAndResumed(api, pool, holder).pipe(
    Effect.catchTag("PoolHolderGone", () =>
      Effect.fail(new SandboxUnavailable({ retryable: false, detail: HOLDER_GONE })),
    ),
    Effect.catch((failure) =>
      Predicate.isTagged(failure, "SandboxUnavailable")
        ? Effect.fail(failure)
        : Effect.as(Effect.logWarning(`a sandbox pool was not read: ${failure._tag}`), undefined),
    ),
  );

  yield* refilledLater(api, pool, size);
  yield* Effect.logInfo("a sandbox pool was asked").pipe(
    Effect.annotateLogs({ pooled: pooled !== undefined }),
  );

  return pooled ?? (yield* coldCreate);
});

const poolReconciled = Effect.fnUntraced(function* (api: SandboxService) {
  const { hash } = yield* Effect.flatMap(AgentImage, (image) => image.provision).pipe(
    Effect.mapError(() => new SandboxUnavailable({ detail: IMAGE_UNREAD })),
  );

  const base = yield* readyBaseSnapshotFor({
    ...homeOf(api),
    provisionHash: hash,
    vcpus: api.defaultVcpus,
  });

  const baseSnapshotId = Option.getOrUndefined(base)?.snapshotId;
  const now = yield* DateTime.now;

  const dropped = yield* dropStaleSandboxesInPool(homeOf(api), {
    baseSnapshotId,
    buildingBefore: DateTime.toDateUtc(DateTime.subtractDuration(now, BUILDING_LIMIT)),
    seededBefore: DateTime.toDateUtc(DateTime.subtractDuration(now, SEEDED_KEPT)),
  });

  yield* Effect.forEach(
    dropped.filter((name) => name !== null),
    (name) => pooledDeleted(api, name),
    { discard: true },
  );
  const size = yield* basePoolSize;

  if (size > 0 && baseSnapshotId !== undefined) {
    const pool = { ...homeOf(api), snapshotId: baseSnapshotId };
    yield* afterResponse("a sandbox pool's fill", filled(api, pool, size));
  }

  return dropped.length;
});

export const reconcileSandboxPool = Effect.fnUntraced(function* () {
  const registry = yield* SandboxRegistry;
  const apis = yield* Effect.forEach(registry.cloudProviders, registry.cloud);
  const dropped = yield* Effect.forEach(apis.filter(keepsPool), poolReconciled);

  return dropped.reduce((sum, count) => sum + count, 0);
});
