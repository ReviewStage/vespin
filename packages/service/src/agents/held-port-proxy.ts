import type { DatabaseServices } from "@repo/database/core/query";
import { withSessionClaim } from "@repo/database/models/session-claims";
import type { SandboxError, SandboxRunning, SandboxService } from "@repo/sandbox";
import { type Context, Deferred, Effect, Exit, Predicate, Result } from "effect";
import {
  openPortProxy,
  type PortProxy,
  PortProxyRefused,
  type PortRouteLock,
} from "./sandbox-port-proxy.js";

const HELD_MOST = 512;

interface HeldProxy {
  readonly running: string;
  readonly proxy: PortProxy;
}

interface OpeningProxy {
  readonly running: string;
  readonly result: Deferred.Deferred<PortProxy, SandboxError | PortProxyRefused>;
}

const held = new Map<string, HeldProxy>();

const opening = new Map<string, OpeningProxy>();

function standingProxy(running: SandboxRunning): PortProxy | undefined {
  const standing = held.get(running.name);

  return standing?.running === running.running ? standing.proxy : undefined;
}

function keepProxy(running: SandboxRunning, proxy: PortProxy): void {
  held.delete(running.name);

  if (held.size >= HELD_MOST) {
    const oldest = held.keys().next();

    if (oldest.done !== true) held.delete(oldest.value);
  }

  held.set(running.name, { running: running.running, proxy });
}

export function droppedPortProxy(running: SandboxRunning): Effect.Effect<void> {
  return Effect.sync(() => {
    if (held.get(running.name)?.running === running.running) held.delete(running.name);

    if (opening.get(running.name)?.running === running.running) opening.delete(running.name);
  });
}

export function sessionRouteLock(
  sessionId: string,
  context: Context.Context<DatabaseServices>,
): PortRouteLock {
  return (rotation) =>
    withSessionClaim(sessionId, Effect.result(rotation)).pipe(
      Effect.provideContext(context),
      Effect.mapError(
        (failure) =>
          new PortProxyRefused({ detail: `the session was not claimed: ${failure._tag}` }),
      ),
      Effect.flatMap(Effect.fromResult),
    );
}

export function heldPortProxy(
  api: SandboxService,
  running: SandboxRunning,
  routeLocked: PortRouteLock,
): Effect.Effect<PortProxy, SandboxError | PortProxyRefused> {
  return Effect.suspend(() => {
    const standing = standingProxy(running);

    if (standing !== undefined) return Effect.succeed(standing);

    const inFlight = opening.get(running.name);

    if (inFlight?.running === running.running) {
      return Deferred.await(inFlight.result);
    }

    const entry: OpeningProxy = {
      running: running.running,
      result: Deferred.makeUnsafe<PortProxy, SandboxError | PortProxyRefused>(),
    };

    opening.set(running.name, entry);

    const settled = Effect.exit(openPortProxy(api, running, routeLocked)).pipe(
      Effect.flatMap((exit) =>
        Effect.gen(function* () {
          const current = opening.get(running.name) === entry;

          if (current) opening.delete(running.name);

          if (current && Exit.isSuccess(exit)) keepProxy(running, exit.value);

          yield* Deferred.done(entry.result, exit);
        }),
      ),
    );

    return Effect.uninterruptibleMask((restore) =>
      Effect.andThen(
        Effect.forkDetach(settled, { startImmediately: true }),
        restore(Deferred.await(entry.result)),
      ),
    );
  });
}

export function throughPortProxy<A, E, R>(
  api: SandboxService,
  running: SandboxRunning,
  routeLocked: PortRouteLock,
  use: (proxy: PortProxy) => Effect.Effect<A, E | PortProxyRefused, R>,
): Effect.Effect<A, E | SandboxError | PortProxyRefused, R> {
  return Effect.gen(function* () {
    const standing = standingProxy(running);

    if (standing !== undefined) {
      const first = yield* Effect.result(use(standing));

      if (Result.isSuccess(first)) return first.success;

      if (!Predicate.isTagged(first.failure, "PortProxyRefused")) {
        return yield* Effect.fail(first.failure);
      }

      yield* droppedPortProxy(running);
    }

    return yield* use(yield* heldPortProxy(api, running, routeLocked));
  });
}
