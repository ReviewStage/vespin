import type { Effect, Stream } from "effect";

export type RelayFrame = { readonly text: string } | { readonly bytes: Uint8Array };

export interface RelaySocket {
  readonly frames: Stream.Stream<RelayFrame>;
  readonly send: (frame: RelayFrame) => Effect.Effect<void>;
  readonly close: (code: number, reason?: string) => Effect.Effect<void>;
}
