import { EXCESS_KEYS, unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Deferred, Effect, Result, Schema, type Scope, Stream } from "effect";
import { Base64 } from "effect/encoding";
import type { CallCredential } from "./account-call.js";
import { portForwardAddress } from "./agent-ports-client.js";
import { openedUnderCredential } from "./relay-credential.js";
import type {
  ListenOnLoopback,
  LoopbackConnection,
  OpenTerminalSocket,
  TerminalSocket,
} from "./relay-socket.js";
import {
  FORWARD_PORT,
  TUNNEL_FRAME,
  type TunnelFrame,
  tunnelFrameSchema,
} from "./sandbox-tunnel-wire.js";

const LOCAL_PORT_TRIES = 20;

export interface PortForwardTunnelDependencies {
  readonly socketOrigin: string | undefined;
  readonly credential: CallCredential;
  readonly openSocket: OpenTerminalSocket;
  readonly listen: ListenOnLoopback;
}

export interface ForwardTarget {
  readonly agentId: string;
  readonly port: number;
  readonly localPort?: number;
}

export interface ForwardedPort {
  readonly port: number;
  readonly localPort: number | undefined;
  readonly connected: boolean;
}

interface Tunnel {
  readonly socket: TerminalSocket;
  readonly channels: Map<number, LoopbackConnection>;
  nextChannel: number;
}

interface Forward {
  readonly agentId: string;
  readonly port: number;
  readonly scope: Scope.Scope;
  tunnel: Deferred.Deferred<Tunnel | undefined> | undefined;
  connected: boolean;
}

const readFrame = readEither(Schema.fromJsonString(tunnelFrameSchema), {
  excess: EXCESS_KEYS.DROP,
});

function frameText(frame: TunnelFrame): string {
  return JSON.stringify(
    frame.type === TUNNEL_FRAME.DATA ? { ...frame, data: Base64.encode(frame.data) } : frame,
  );
}

function heard(tunnel: Tunnel, text: string): Effect.Effect<void> {
  const frame = Result.getOrUndefined(readFrame(unparsedWire(text)));
  const connection = frame === undefined ? undefined : tunnel.channels.get(frame.channel);

  if (frame === undefined || connection === undefined) return Effect.void;

  if (frame.type === TUNNEL_FRAME.DATA) return connection.write(frame.data);

  if (frame.type !== TUNNEL_FRAME.CLOSE) return Effect.void;
  tunnel.channels.delete(frame.channel);

  return connection.close;
}

function listened(listen: ListenOnLoopback, target: ForwardTarget) {
  return Effect.gen(function* () {
    const first = target.localPort ?? target.port;

    const last =
      target.localPort === undefined
        ? Math.min(first + LOCAL_PORT_TRIES - 1, FORWARD_PORT.MAX)
        : first;

    for (let localPort = first; localPort <= last; localPort++) {
      const accepted = yield* listen(localPort);

      if (accepted !== undefined) return { localPort, accepted };
    }

    return undefined;
  });
}

export function forwardPort(
  dependencies: PortForwardTunnelDependencies,
  target: ForwardTarget,
  moved: Effect.Effect<void>,
): Effect.Effect<ForwardedPort, never, Scope.Scope> {
  const { socketOrigin, credential, openSocket, listen } = dependencies;

  const tunneled = (forward: Forward, opened: Deferred.Deferred<Tunnel | undefined>) => {
    let tunnel: Tunnel | undefined;

    const ended = Effect.suspend(() => {
      forward.tunnel = undefined;
      forward.connected = false;
      const held = [...(tunnel?.channels.values() ?? [])];
      tunnel?.channels.clear();

      return Effect.andThen(
        Deferred.succeed(opened, undefined),
        Effect.andThen(
          Effect.forEach(held, (connection) => connection.close, { discard: true }),
          moved,
        ),
      );
    });

    const open = Effect.gen(function* () {
      if (socketOrigin === undefined) return;

      const address = portForwardAddress(socketOrigin, {
        agentId: forward.agentId,
        port: forward.port,
      });

      const opening = yield* openedUnderCredential(credential, openSocket, address);

      if (!("socket" in opening)) return;
      const standing: Tunnel = { socket: opening.socket, channels: new Map(), nextChannel: 0 };
      tunnel = standing;
      forward.connected = true;
      yield* moved;
      yield* Deferred.succeed(opened, standing);
      yield* Stream.runForEach(opening.socket.arrivals, (arrival) =>
        "text" in arrival ? heard(standing, arrival.text) : Effect.void,
      );
    });

    return Effect.ensuring(Effect.scoped(open), ended);
  };

  const tunnelOf = (forward: Forward) =>
    Effect.suspend(() => {
      if (forward.tunnel !== undefined) return Deferred.await(forward.tunnel);
      const opened = Deferred.makeUnsafe<Tunnel | undefined>();
      forward.tunnel = opened;

      return Effect.andThen(
        Effect.forkIn(tunneled(forward, opened), forward.scope),
        Deferred.await(opened),
      );
    });

  const carry = (forward: Forward, connection: LoopbackConnection) =>
    Effect.gen(function* () {
      const tunnel = yield* tunnelOf(forward);

      if (tunnel === undefined) return yield* connection.close;
      const channel = tunnel.nextChannel++;
      tunnel.channels.set(channel, connection);
      const send = (frame: TunnelFrame) => tunnel.socket.send({ text: frameText(frame) });
      yield* send({ type: TUNNEL_FRAME.OPEN, channel });
      yield* Stream.runForEach(connection.received, (data) =>
        tunnel.channels.has(channel)
          ? send({ type: TUNNEL_FRAME.DATA, channel, data })
          : Effect.void,
      );

      if (tunnel.channels.delete(channel)) yield* send({ type: TUNNEL_FRAME.CLOSE, channel });
    });

  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const bound = yield* listened(listen, target);

    const forward: Forward = {
      agentId: target.agentId,
      port: target.port,
      scope,
      tunnel: undefined,
      connected: false,
    };

    if (bound !== undefined) {
      yield* Effect.forkIn(
        Stream.runForEach(bound.accepted, (connection) =>
          Effect.forkIn(carry(forward, connection), scope),
        ),
        scope,
      );
    }

    return {
      port: target.port,
      localPort: bound?.localPort,
      get connected() {
        return forward.connected;
      },
    };
  });
}
