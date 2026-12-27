import {
  agentSandboxRelease,
  type DeletePendingAgentSandbox,
  deletePendingAgentSandboxes,
  type IdleAgentSandbox,
  idleAgentSandboxes,
  pausedAgentSandboxesUnused,
} from "@repo/database/models/agent-sandboxes";
import {
  recordSessionSandboxPaused,
  type TakingSessionSandbox,
  takingSessionSandboxes,
} from "@repo/database/models/agent-session-sandboxes";
import { hasOpenTurn, hasTurnAtWork } from "@repo/database/models/turn-state";
import {
  isCloudProvider,
  SANDBOX_LEASE_TTL,
  SANDBOX_STOP_AFTER,
  Sandbox,
  SandboxRegistry,
  type SandboxRegistryService,
  type SandboxService,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER_KEYS, type SandboxProviderKey } from "@repo/wire";
import { Array as Arr, Clock, DateTime, Duration, Effect, Exit, Option, Scope } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { MAINTENANCE_SWEEP } from "../../maintenance/maintenance-bounds.js";
import {
  pausedSandboxResumedForSave,
  pausedSandboxSaveStarted,
  putAwayDeleteRetried,
  putAwayResumed,
  SNAPSHOT_TAKING_GRACE,
  withSaveClaim,
} from "../agent-sandbox-open.js";
import { sandboxHome } from "../sandbox-home.js";
import { runnerLeaseIfFreeScoped } from "./runner-lease.js";
import { pausedRunnerRetired, sandboxPutAwayClaimed } from "./runner-sessions.js";

const PUT_AWAY_SWEEP = {
  LIMIT: 50,
  SAVE_LIMIT: 3,
  CONCURRENCY: 10,
  CLEANUP_MARGIN: Duration.seconds(30),
  SNAPSHOT_BOUND: Duration.minutes(2),
  BOOT_LIMIT: Duration.hours(1),
} as const;

const CLOUD_PROVIDERS = SANDBOX_PROVIDER_KEYS.filter(isCloudProvider);

interface SweepBounds {
  readonly usedBy: Date;
  readonly unusedSince: Date;
  readonly until: number;
}

interface LeasedSandbox {
  readonly agentId: string;
}

interface ClaimedSandbox<S extends LeasedSandbox = IdleAgentSandbox> {
  readonly sandbox: S;
  readonly lease: Scope.Closeable;
}

interface ClaimedSweep {
  readonly idle: readonly ClaimedSandbox[];
  readonly unused: readonly ClaimedSandbox[];
  readonly pending: readonly ClaimedSandbox<DeletePendingAgentSandbox>[];
  readonly taking: readonly ClaimedSandbox<TakingSessionSandbox>[];
}

const claimedIn =
  (leases: Scope.Scope) =>
  <S extends LeasedSandbox>(sandbox: S) =>
    Effect.gen(function* () {
      const lease = yield* Scope.fork(leases);
      const claimed = yield* Scope.provide(runnerLeaseIfFreeScoped(sandbox.agentId), lease);

      return claimed
        ? Option.some<ClaimedSandbox<S>>({ sandbox, lease })
        : Option.none<ClaimedSandbox<S>>();
    });

const stillIdle = (sandbox: IdleAgentSandbox, usedBy: Date, turnHolds: typeof hasTurnAtWork) =>
  Effect.gen(function* () {
    const row = yield* agentSandboxRelease(sandbox.sandboxName);

    if (Option.isNone(row) || row.value.usedAt > usedBy) return false;

    if (yield* turnHolds(row.value.conversationId)) {
      yield* Effect.logInfo("an idle sandbox is left up: its agent has a turn open");

      return false;
    }

    return true;
  });

const putAwayClaimed = (api: SandboxService, claimed: ClaimedSandbox, bounds: SweepBounds) =>
  Effect.gen(function* () {
    const left = bounds.until - (yield* Clock.currentTimeMillis);

    if (
      !api.capabilities.snapshotEventual &&
      left < Duration.toMillis(PUT_AWAY_SWEEP.SNAPSHOT_BOUND)
    ) {
      yield* Effect.logInfo("an idle sandbox is left for the next sweep, too late to snapshot");

      return false;
    }

    if (!(yield* stillIdle(claimed.sandbox, bounds.usedBy, hasTurnAtWork))) return false;

    return yield* sandboxPutAwayClaimed(claimed.sandbox);
  });

const savePutOff = (sandbox: IdleAgentSandbox, unusedSince: Date) =>
  Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;
    const row = yield* agentSandboxRelease(sandbox.sandboxName);

    if (Option.isNone(row) || row.value.usedAt > unusedSince) return;
    yield* recordSessionSandboxPaused(sandbox.sessionId, sandbox.sandboxName, at);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an unsaved sandbox kept its place in the queue: ${failure._tag}`),
    ),
  );

const saveStartedClaimed = (api: SandboxService, { sandbox }: ClaimedSandbox, unusedSince: Date) =>
  Effect.gen(function* () {
    const stillUnused = stillIdle(sandbox, unusedSince, hasOpenTurn);

    if (!(yield* stillUnused)) return false;

    return yield* withSaveClaim(
      sandbox.sessionId,
      Effect.gen(function* () {
        const resumed = yield* pausedRunnerRetired(sandbox, (command) =>
          pausedSandboxResumedForSave(api, sandbox, command, stillUnused),
        );

        if (resumed === undefined) return false;

        return yield* pausedSandboxSaveStarted(api, sandbox, resumed);
      }),
    );
  }).pipe(
    Effect.onExit((exit) =>
      Exit.isSuccess(exit) && exit.value ? Effect.void : savePutOff(sandbox, unusedSince),
    ),
  );

const settledBefore = <S extends LeasedSandbox, E extends { readonly _tag: string }, R>(
  claimed: ClaimedSandbox<S>,
  sandboxName: string,
  bounds: SweepBounds,
  settled: Effect.Effect<boolean, E, R>,
) =>
  Effect.gen(function* () {
    const left = Math.max(0, bounds.until - (yield* Clock.currentTimeMillis));
    const done = yield* settled.pipe(Effect.timeoutOption(Duration.millis(left)));

    if (Option.isNone(done)) {
      yield* Effect.logWarning("an idle sandbox was not settled before the sweep's end");

      return false;
    }

    return done.value;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`an idle sandbox was not settled: ${failure._tag}`), false),
    ),
    Effect.ensuring(Scope.close(claimed.lease, Exit.void)),
    Effect.annotateLogs({ sandboxName }),
  );

const claimedSettled = (api: SandboxService, claimed: ClaimedSweep, bounds: SweepBounds) =>
  Effect.gen(function* () {
    const options = { concurrency: PUT_AWAY_SWEEP.CONCURRENCY };

    const [putAway, saving, deleted, resumed] = yield* Effect.all(
      [
        Effect.forEach(
          claimed.idle,
          (each) =>
            settledBefore(
              each,
              each.sandbox.sandboxName,
              bounds,
              putAwayClaimed(api, each, bounds),
            ),
          options,
        ),
        Effect.forEach(
          claimed.unused,
          (each) =>
            settledBefore(
              each,
              each.sandbox.sandboxName,
              bounds,
              saveStartedClaimed(api, each, bounds.unusedSince),
            ),
          options,
        ),
        Effect.forEach(
          claimed.pending,
          (each) =>
            settledBefore(
              each,
              each.sandbox.sandboxName,
              bounds,
              putAwayDeleteRetried(api, each.sandbox.sandboxName),
            ),
          options,
        ),
        Effect.forEach(
          claimed.taking,
          (each) =>
            settledBefore(each, each.sandbox.instanceId, bounds, putAwayResumed(api, each.sandbox)),
          options,
        ),
      ],
      { concurrency: "unbounded" },
    );

    yield* Effect.logInfo("the sweep put idle sandboxes away").pipe(
      Effect.annotateLogs({
        claimed: claimed.idle.length,
        putAway: putAway.filter(Boolean).length,
        unused: claimed.unused.length,
        saving: saving.filter(Boolean).length,
        deletePending: claimed.pending.length,
        deleted: deleted.filter(Boolean).length,
        taking: claimed.taking.length,
        resumed: resumed.filter(Boolean).length,
      }),
    );
  });

export const putAwayIdleSandboxes = /* @__PURE__ */ Effect.fn("web/putAwayIdleSandboxes")(
  function* (now: number) {
    const api = yield* Sandbox;

    const usedAfter =
      api.untouchedLifetime === undefined || api.pausedSavedAfter !== undefined
        ? undefined
        : new Date(
            now - Duration.toMillis(Duration.sum(api.untouchedLifetime, SANDBOX_STOP_AFTER)),
          );

    const usedBy = new Date(now - Duration.toMillis(SANDBOX_LEASE_TTL));

    const home = yield* sandboxHome;

    const idle = yield* idleAgentSandboxes(
      home,
      usedBy,
      usedAfter,
      new Date(now - Duration.toMillis(PUT_AWAY_SWEEP.BOOT_LIMIT)),
      PUT_AWAY_SWEEP.LIMIT,
      CLOUD_PROVIDERS,
    );

    const savedAfter = api.pausedSavedAfter;
    const unusedSince = new Date(now - Duration.toMillis(savedAfter ?? Duration.zero));

    const unused =
      savedAfter === undefined
        ? []
        : yield* pausedAgentSandboxesUnused(home, unusedSince, PUT_AWAY_SWEEP.SAVE_LIMIT);

    const pending = yield* deletePendingAgentSandboxes(home, PUT_AWAY_SWEEP.LIMIT);
    const takingBy = new Date(now - Duration.toMillis(SNAPSHOT_TAKING_GRACE));
    const taking = yield* takingSessionSandboxes(home, takingBy, PUT_AWAY_SWEEP.LIMIT);

    const sweepEnds = Duration.subtract(
      Duration.seconds(MAINTENANCE_SWEEP.MAX_DURATION_SECONDS),
      PUT_AWAY_SWEEP.CLEANUP_MARGIN,
    );

    const bounds = { usedBy, unusedSince, until: now + Duration.toMillis(sweepEnds) };

    const leases = yield* Scope.make();

    const claimedOf = <S extends LeasedSandbox>(sandboxes: readonly S[]) =>
      Effect.map(
        Effect.forEach(sandboxes, claimedIn(leases), { concurrency: PUT_AWAY_SWEEP.CONCURRENCY }),
        Arr.getSomes,
      );

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const claimed: ClaimedSweep = yield* restore(
          Effect.all({
            idle: claimedOf(idle),
            unused: claimedOf(unused),
            pending: claimedOf(pending),
            taking: claimedOf(taking),
          }),
        ).pipe(Effect.onError((cause) => Scope.close(leases, Exit.failCause(cause))));

        yield* afterResponse(
          "the sweep's put-aways",
          restore(claimedSettled(api, claimed, bounds)).pipe(
            Effect.onExit((exit) => Scope.close(leases, exit)),
          ),
        );

        return Object.values(claimed).reduce((total, each) => total + each.length, 0);
      }),
    );
  },
);

const putAwayIdleOn =
  (registry: SandboxRegistryService, now: number) => (provider: SandboxProviderKey) =>
    Effect.flatMap(registry.cloud(provider), (sandbox) =>
      Effect.provideService(putAwayIdleSandboxes(now), Sandbox, sandbox),
    ).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a provider's idle sandboxes were not swept: ${failure._tag}`).pipe(
            Effect.annotateLogs({ provider }),
          ),
          0,
        ),
      ),
    );

export const putAwayIdleSandboxesOfEachProvider = (now: number) =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    Effect.forEach(registry.cloudProviders, putAwayIdleOn(registry, now), {
      concurrency: "unbounded",
    }),
  ).pipe(Effect.map(Arr.reduce(0, (total, claimed) => total + claimed)));
