import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { VoiceCallRow } from "@repo/database/models/voice-calls";
import type { Effect } from "effect";
import type { ConnectClientEvent } from "openai/resources/live/sideband/sideband";
import type { LiveEvent } from "./live-sideband.js";

export interface VoiceCallHolder {
  readonly call: VoiceCallRow;
  readonly holds: Effect.Effect<boolean, StoreFailure, DatabaseServices>;
  readonly send: (
    event: ConnectClientEvent,
  ) => Effect.Effect<boolean, StoreFailure, DatabaseServices>;
}

interface VoiceCallObserving<R> {
  readonly observe: (event: LiveEvent) => Effect.Effect<void, StoreFailure, R>;
  readonly beside: Effect.Effect<void, StoreFailure, R>;
}

export type VoiceCallObserver<R> = (
  holder: VoiceCallHolder,
) => Effect.Effect<VoiceCallObserving<R>, StoreFailure, R>;
