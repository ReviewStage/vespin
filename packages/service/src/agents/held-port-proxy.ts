import type { DatabaseServices } from "@repo/database/core/query";
import { sessionSandboxLocked } from "@repo/database/models/agent-session-sandboxes";
import type { SandboxError, SandboxRunning, SandboxService } from "@repo/sandbox";
import { type Context, Effect, Predicate, Result } from "effect";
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

const held = new Map<string, HeldProxy>();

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
  });
}

export function sessionRouteLock(
  sessionId: string,
  context: Context.Context<DatabaseServices>,
): PortRouteLock {
  return (rotation) =>
    sessionSandboxLocked(sessionId, Effect.result(rotation)).pipe(
      Effect.provideContext(context),
      Effect.mapError(() => new PortProxyRefused({ detail: "the route's lock was not taken" })),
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

    return Effect.tap(openPortProxy(api, running, routeLocked), (proxy) =>
      Effect.sync(() => keepProxy(running, proxy)),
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
