import { Duration, Effect } from "effect";
import type { AccountRenewalWindow } from "./session-manager.js";

export interface RenewalHold<Handle> {
  readonly begin: () => Handle | undefined;
  readonly end: (hold: Handle) => void;
  readonly timeLeft: Effect.Effect<Duration.Duration>;
}

export function renewalHeldBy<Handle>(
  hold: RenewalHold<Handle>,
): AccountRenewalWindow["whileFinishing"] {
  return (use) =>
    Effect.acquireUseRelease(
      Effect.sync(() => hold.begin()),
      (held) => use(held === undefined ? Effect.succeed(Duration.zero) : hold.timeLeft),
      (held) => (held === undefined ? Effect.void : Effect.sync(() => hold.end(held))),
    );
}
