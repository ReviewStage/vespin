import type { Effect, Scope, Stream } from "effect";

export type TerminalSocketArrival =
  | { readonly bytes: Uint8Array }
  | { readonly text: string }
  | { readonly close: number };

type TerminalSocketFrame = { readonly bytes: Uint8Array } | { readonly text: string };

export interface TerminalSocket {
  readonly arrivals: Stream.Stream<TerminalSocketArrival>;
  send(frame: TerminalSocketFrame): Effect.Effect<void>;
  readonly pause: Effect.Effect<void>;
  readonly resume: Effect.Effect<void>;
}

export type TerminalSocketOpening =
  | { readonly socket: TerminalSocket }
  | { readonly refused: number }
  | { readonly unreachable: true };

export type OpenTerminalSocket = (
  url: string,
  headers: Readonly<Record<string, string>>,
) => Effect.Effect<TerminalSocketOpening, never, Scope.Scope>;

export interface LoopbackConnection {
  readonly received: Stream.Stream<Uint8Array>;
  write(bytes: Uint8Array): Effect.Effect<void>;
  readonly close: Effect.Effect<void>;
}

export type ListenOnLoopback = (
  port: number,
) => Effect.Effect<Stream.Stream<LoopbackConnection> | undefined, never, Scope.Scope>;
