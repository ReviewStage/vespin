import type { Effect, Stream } from "effect";
import type { SocketError } from "effect/socket/Socket";

export type RelayFrame = { readonly text: string } | { readonly bytes: Uint8Array };

export interface RelaySocket {
  readonly frames: Stream.Stream<RelayFrame>;
  readonly send: (frame: RelayFrame) => Effect.Effect<void, SocketError>;
  readonly close: (code: number, reason?: string) => Effect.Effect<void>;
}
