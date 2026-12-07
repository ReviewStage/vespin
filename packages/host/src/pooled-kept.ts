import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { Cause, Effect } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";

export function pooledOrElse(
  unread: string,
): <Value>(pooled: Effect.Effect<Value>, beside: Effect.Effect<Value>) => Effect.Effect<Value> {
  return (pooled, beside) =>
    Effect.catchCause(pooled, (cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.andThen(
            reportUnexpected(unread, { cause: failureKind(Cause.squash(cause)) }),
            beside,
          ),
    );
}

export function switchedKept<Key, Rows>(
  on: () => boolean,
  pooled: HeldKept<Key, Rows>,
  kept: HeldKeeping<Key, Rows>,
): HeldKeeping<Key, Rows> {
  const legacy = "ephemeral" in kept ? undefined : kept;

  return {
    loaded: (key) =>
      Effect.suspend(() => (on() ? pooled.loaded(key) : (legacy?.loaded(key) ?? Effect.undefined))),
    keep: (key, rows) =>
      Effect.suspend(() =>
        on() ? pooled.keep(key, rows) : (legacy?.keep(key, rows) ?? Effect.void),
      ),
    forget: (key) =>
      Effect.suspend(() => (on() ? pooled.forget(key) : (legacy?.forget(key) ?? Effect.void))),
  };
}
