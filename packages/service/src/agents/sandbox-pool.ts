import type { DatabaseServices } from "@repo/database/core/query";
import { readyBaseSnapshotFor } from "@repo/database/models/base-snapshots";
import { sandboxesOpenedSince } from "@repo/database/models/sandbox-owners";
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
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Array as Arr, Config, Data, DateTime, Duration, Effect, Option } from "effect";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { AgentImage } from "./coder-host/agent-image.js";
import { homeOf } from "./sandbox-home.js";
import { leftBehindRecorded } from "./sandbox-left-behind.js";

const POOL_SIZE_CONFIG = "SANDBOX_POOL_SIZE";

const PRODUCTION_POOL_SIZE = 5;

const POOL_LABEL = "sandbox-pool-";

const POOL_TAGS = { purpose: "sandbox-pool" } as const;

const BUILDING_LIMIT = Duration.minutes(3);

const SEEDED_KEPT = Duration.hours(4);

const QUIET_MINUTE = { SPAN: Duration.minutes(1), MOST_OPENED: 10 } as const;

const IMAGE_UNREAD = "the agents' image could not be read";

class PoolSlotLost extends Data.TaggedError("PoolSlotLost") {}

const poolSize = Config.all({
  asked: Config.option(Config.Int(POOL_SIZE_CONFIG)),
  deployment: Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
}).pipe(
  Effect.map(({ asked, deployment }) =>
    Option.getOrElse(asked, () =>
      Option.contains(deployment, DEPLOYMENT_ENVIRONMENT.PRODUCTION) ? PRODUCTION_POOL_SIZE : 0,
    ),
  ),
  Effect.catch((failure) =>
    Effect.as(Effect.logError(`${POOL_SIZE_CONFIG} was not read: ${failure.message}`), 0),
  ),
);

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

const slotBegun = Effect.fnUntraced(function* (pool: SandboxPool, size: number) {
  const now = yield* DateTime.now;

  const opened = yield* sandboxesOpenedSince(
    DateTime.toDateUtc(DateTime.subtractDuration(now, QUIET_MINUTE.SPAN)),
  );

  if (opened > QUIET_MINUTE.MOST_OPENED) {
    yield* Effect.logInfo("a sandbox pool's refill was held back in a busy minute").pipe(
      Effect.annotateLogs({ opened }),
    );

    return Option.none<string>();
  }

  return yield* beginSandboxInPool(pool, size, DateTime.toDateUtc(now));
});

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

const returnedToPool = (api: SandboxService, pool: SandboxPool, name: string) =>
  Effect.flatMap(DateTime.nowAsDate, (now) => returnSandboxToPool(pool, name, now)).pipe(
    Effect.catch((failure) => Effect.andThen(logStoreFailure(failure), pooledDeleted(api, name))),
  );

const claimedAndResumed = Effect.fnUntraced(function* (api: SandboxService, pool: SandboxPool) {
  const claimed = yield* claimSandboxInPool(pool);

  if (Option.isNone(claimed)) return undefined;
  const name = claimed.value;

  const resumed = yield* api
    .resume(name)
    .pipe(
      Effect.catch((failure) =>
        isStartLimited(failure)
          ? Effect.andThen(returnedToPool(api, pool, name), Effect.fail(failure))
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
): Effect.fn.Return<OpenedSandbox, E | SandboxUnavailable, R | DatabaseServices> {
  const size = api.provider === SANDBOX_PROVIDER.INSTABOX ? yield* poolSize : 0;

  if (size <= 0) return yield* coldCreate;
  const pool = { ...homeOf(api), snapshotId };

  const pooled = yield* claimedAndResumed(api, pool).pipe(
    Effect.catch((failure) =>
      isStartLimited(failure)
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

export const reconcileSandboxPool = Effect.fnUntraced(function* () {
  const registry = yield* SandboxRegistry;
  const size = yield* poolSize;

  if (size <= 0 || !registry.cloudProviders.includes(SANDBOX_PROVIDER.INSTABOX)) return 0;
  const api = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);

  const { hash } = yield* Effect.flatMap(AgentImage, (image) => image.provision).pipe(
    Effect.mapError(() => new SandboxUnavailable({ detail: IMAGE_UNREAD })),
  );

  const base = yield* readyBaseSnapshotFor({
    ...homeOf(api),
    provisionHash: hash,
    vcpus: api.defaultVcpus,
  });

  if (Option.isNone(base)) return 0;
  const pool = { ...homeOf(api), snapshotId: base.value.snapshotId };
  const now = yield* DateTime.now;

  const dropped = yield* dropStaleSandboxesInPool(pool, {
    buildingBefore: DateTime.toDateUtc(DateTime.subtractDuration(now, BUILDING_LIMIT)),
    seededBefore: DateTime.toDateUtc(DateTime.subtractDuration(now, SEEDED_KEPT)),
  });

  yield* Effect.forEach(
    dropped.filter((name) => name !== null),
    (name) => pooledDeleted(api, name),
    { discard: true },
  );
  yield* afterResponse("a sandbox pool's fill", filled(api, pool, size));

  return dropped.length;
});
