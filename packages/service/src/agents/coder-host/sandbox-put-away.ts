import {
  agentSandboxRelease,
  type IdleAgentSandbox,
  idleAgentSandboxes,
} from "@repo/database/models/agent-sandboxes";
import {
  SANDBOX_IDLE,
  SANDBOX_STOP_AFTER,
  Sandbox,
  SandboxRegistry,
  type SandboxRegistryService,
} from "@repo/sandbox";
import type { SandboxProviderKey } from "@repo/wire";
import { Array as Arr, Clock, Duration, Effect, Exit, Option, Scope } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { MAINTENANCE_SWEEP } from "../../maintenance/maintenance-bounds.js";
import { sandboxHome } from "../sandbox-home.js";
import { runnerLeaseIfFreeScoped } from "./runner-lease.js";
import { sandboxPutAwayClaimed } from "./runner-sessions.js";

const PUT_AWAY_SWEEP = {
  LIMIT: 50,
  CONCURRENCY: 10,
  CLEANUP_MARGIN: Duration.seconds(30),
} as const;

interface SweepBounds {
  readonly usedBy: Date;
  readonly until: number;
}

interface ClaimedSandbox {
  readonly sandbox: IdleAgentSandbox;
  readonly lease: Scope.Closeable;
}

const claimedIn = (leases: Scope.Scope) => (sandbox: IdleAgentSandbox) =>
  Effect.gen(function* () {
    const lease = yield* Scope.fork(leases);
    const claimed = yield* Scope.provide(runnerLeaseIfFreeScoped(sandbox.agentId), lease);

    return claimed
      ? Option.some<ClaimedSandbox>({ sandbox, lease })
      : Option.none<ClaimedSandbox>();
  });

const stillIdle = (sandbox: IdleAgentSandbox, usedBy: Date) =>
  Effect.map(
    agentSandboxRelease(sandbox.sandboxName),
    Option.exists((row) => row.usedAt <= usedBy),
  );

const putAwayBefore = (claimed: ClaimedSandbox, bounds: SweepBounds) =>
  Effect.gen(function* () {
    if (!(yield* stillIdle(claimed.sandbox, bounds.usedBy))) return false;
    const left = Math.max(0, bounds.until - (yield* Clock.currentTimeMillis));

    const done = yield* sandboxPutAwayClaimed(claimed.sandbox).pipe(
      Effect.timeoutOption(Duration.millis(left)),
    );

    if (Option.isNone(done)) {
      yield* Effect.logWarning("an idle sandbox was not put away before the sweep's end");

      return false;
    }

    return done.value;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`an idle sandbox was not put away: ${failure._tag}`), false),
    ),
    Effect.ensuring(Scope.close(claimed.lease, Exit.void)),
    Effect.annotateLogs({ sandboxName: claimed.sandbox.sandboxName }),
  );

const claimedPutAway = (claimed: readonly ClaimedSandbox[], bounds: SweepBounds) =>
  Effect.gen(function* () {
    const done = yield* Effect.forEach(claimed, (each) => putAwayBefore(each, bounds), {
      concurrency: PUT_AWAY_SWEEP.CONCURRENCY,
    });

    yield* Effect.logInfo("the sweep put idle sandboxes away").pipe(
      Effect.annotateLogs({ claimed: claimed.length, putAway: done.filter(Boolean).length }),
    );
  });

export const putAwayIdleSandboxes = /* @__PURE__ */ Effect.fn("web/putAwayIdleSandboxes")(
  function* (now: number) {
    const { lifetime } = yield* Sandbox;

    const usedAfter =
      lifetime === undefined
        ? undefined
        : new Date(now - Duration.toMillis(Duration.sum(lifetime, SANDBOX_STOP_AFTER)));

    const usedBy = new Date(now - Duration.toMillis(SANDBOX_IDLE));

    const idle = yield* idleAgentSandboxes(
      yield* sandboxHome,
      usedBy,
      usedAfter,
      PUT_AWAY_SWEEP.LIMIT,
    );

    const sweepEnds = Duration.subtract(
      Duration.seconds(MAINTENANCE_SWEEP.MAX_DURATION_SECONDS),
      PUT_AWAY_SWEEP.CLEANUP_MARGIN,
    );

    const bounds = { usedBy, until: now + Duration.toMillis(sweepEnds) };

    const leases = yield* Scope.make();

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const claimed = Arr.getSomes(
          yield* restore(
            Effect.forEach(idle, claimedIn(leases), { concurrency: PUT_AWAY_SWEEP.CONCURRENCY }),
          ).pipe(Effect.onError((cause) => Scope.close(leases, Exit.failCause(cause)))),
        );

        yield* afterResponse(
          "the sweep's put-aways",
          restore(claimedPutAway(claimed, bounds)).pipe(
            Effect.onExit((exit) => Scope.close(leases, exit)),
          ),
        );

        return claimed.length;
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
