import {
  agentSandboxRelease,
  type DeletePendingAgentSandbox,
  deletePendingAgentSandboxes,
  type IdleAgentSandbox,
  idleAgentSandboxes,
} from "@repo/database/models/agent-sandboxes";
import {
  SANDBOX_CAPABILITY,
  SANDBOX_LEASE_TTL,
  SANDBOX_STOP_AFTER,
  Sandbox,
  SandboxRegistry,
  type SandboxService,
  sandboxProviderCan,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER_KEYS } from "@repo/wire";
import { Array as Arr, Clock, Duration, Effect, Exit, Option, Scope } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { MAINTENANCE_SWEEP } from "../../maintenance/maintenance-bounds.js";
import { putAwayDeleteRetried } from "../agent-sandbox-open.js";
import { sandboxHome } from "../sandbox-home.js";
import { runnerLeaseIfFreeScoped } from "./runner-lease.js";
import { sandboxPutAwayClaimed } from "./runner-sessions.js";

const PUT_AWAY_SWEEP = {
  LIMIT: 50,
  CONCURRENCY: 10,
  CLEANUP_MARGIN: Duration.seconds(30),
  SNAPSHOT_BOUND: Duration.minutes(2),
} as const;

const SNAPSHOTTING_PROVIDERS = SANDBOX_PROVIDER_KEYS.filter((provider) =>
  sandboxProviderCan(provider, SANDBOX_CAPABILITY.SNAPSHOT),
);

interface SweepBounds {
  readonly usedBy: Date;
  readonly until: number;
}

interface ClaimedSandbox<S extends DeletePendingAgentSandbox = IdleAgentSandbox> {
  readonly sandbox: S;
  readonly lease: Scope.Closeable;
}

interface ClaimedSweep {
  readonly idle: readonly ClaimedSandbox[];
  readonly pending: readonly ClaimedSandbox<DeletePendingAgentSandbox>[];
}

const claimedIn =
  (leases: Scope.Scope) =>
  <S extends DeletePendingAgentSandbox>(sandbox: S) =>
    Effect.gen(function* () {
      const lease = yield* Scope.fork(leases);
      const claimed = yield* Scope.provide(runnerLeaseIfFreeScoped(sandbox.agentId), lease);

      return claimed
        ? Option.some<ClaimedSandbox<S>>({ sandbox, lease })
        : Option.none<ClaimedSandbox<S>>();
    });

const stillIdle = (sandbox: IdleAgentSandbox, usedBy: Date) =>
  Effect.map(
    agentSandboxRelease(sandbox.sandboxName),
    Option.exists((row) => row.usedAt <= usedBy),
  );

const putAwayClaimed = (claimed: ClaimedSandbox, bounds: SweepBounds) =>
  Effect.gen(function* () {
    const left = bounds.until - (yield* Clock.currentTimeMillis);

    if (left < Duration.toMillis(PUT_AWAY_SWEEP.SNAPSHOT_BOUND)) {
      yield* Effect.logInfo("an idle sandbox is left for the next sweep, too late to snapshot");

      return false;
    }

    if (!(yield* stillIdle(claimed.sandbox, bounds.usedBy))) return false;

    return yield* sandboxPutAwayClaimed(claimed.sandbox);
  });

const settledBefore = <E extends { readonly _tag: string }, R>(
  claimed: ClaimedSandbox<DeletePendingAgentSandbox>,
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
    Effect.annotateLogs({ sandboxName: claimed.sandbox.sandboxName }),
  );

const claimedSettled = (api: SandboxService, claimed: ClaimedSweep, bounds: SweepBounds) =>
  Effect.gen(function* () {
    const options = { concurrency: PUT_AWAY_SWEEP.CONCURRENCY };

    const [putAway, deleted] = yield* Effect.all(
      [
        Effect.forEach(
          claimed.idle,
          (each) => settledBefore(each, bounds, putAwayClaimed(each, bounds)),
          options,
        ),
        Effect.forEach(
          claimed.pending,
          (each) =>
            settledBefore(each, bounds, putAwayDeleteRetried(api, each.sandbox.sandboxName)),
          options,
        ),
      ],
      { concurrency: 2 },
    );

    yield* Effect.logInfo("the sweep put idle sandboxes away").pipe(
      Effect.annotateLogs({
        claimed: claimed.idle.length,
        putAway: putAway.filter(Boolean).length,
        deletePending: claimed.pending.length,
        deleted: deleted.filter(Boolean).length,
      }),
    );
  });

export const putAwayIdleSandboxes = /* @__PURE__ */ Effect.fn("web/putAwayIdleSandboxes")(
  function* (now: number) {
    const api = yield* Sandbox;

    const usedAfter =
      api.untouchedLifetime === undefined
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
      PUT_AWAY_SWEEP.LIMIT,
      SNAPSHOTTING_PROVIDERS,
    );

    const pending = yield* deletePendingAgentSandboxes(home, PUT_AWAY_SWEEP.LIMIT);

    const sweepEnds = Duration.subtract(
      Duration.seconds(MAINTENANCE_SWEEP.MAX_DURATION_SECONDS),
      PUT_AWAY_SWEEP.CLEANUP_MARGIN,
    );

    const bounds = { usedBy, until: now + Duration.toMillis(sweepEnds) };

    const leases = yield* Scope.make();

    const claimedOf = <S extends DeletePendingAgentSandbox>(sandboxes: readonly S[]) =>
      Effect.map(
        Effect.forEach(sandboxes, claimedIn(leases), { concurrency: PUT_AWAY_SWEEP.CONCURRENCY }),
        Arr.getSomes,
      );

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const claimed: ClaimedSweep = yield* restore(
          Effect.all({ idle: claimedOf(idle), pending: claimedOf(pending) }),
        ).pipe(Effect.onError((cause) => Scope.close(leases, Exit.failCause(cause))));

        yield* afterResponse(
          "the sweep's put-aways",
          restore(claimedSettled(api, claimed, bounds)).pipe(
            Effect.onExit((exit) => Scope.close(leases, exit)),
          ),
        );

        return claimed.idle.length + claimed.pending.length;
      }),
    );
  },
);

export const putAwayIdleSandboxesOfEachProvider = (now: number) =>
  Effect.flatMap(SandboxRegistry, (registry) =>
    Effect.forEach(registry.cloudProviders, (provider) =>
      Effect.flatMap(registry.cloud(provider), (sandbox) =>
        Effect.provideService(putAwayIdleSandboxes(now), Sandbox, sandbox),
      ),
    ),
  ).pipe(Effect.map(Arr.reduce(0, (total, claimed) => total + claimed)));
