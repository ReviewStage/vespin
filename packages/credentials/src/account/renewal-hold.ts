/**
 * renewal-hold.ts -- a renewal held open by the platform's background time: begun before the refresh grant, given back once the write that keeps its answer is done, whether it finished, failed, or was cut off.
 *
 * A refresh grant rotates the refresh token on the service before the
 * device writes the answer, so an app suspended between the two presents
 * the rotated token next time, which the service answers by revoking every
 * token of the account's client. A platform that suspends apps, as iOS
 * does, asks for background time around the two (`AccountRenewalWindow`'s
 * `whileFinishing`). The time is always given back, since a hold never
 * ended keeps the app past its allowance and the system ends the app.
 */

import { Duration, Effect } from "effect";
import type { AccountRenewalWindow } from "./session-manager.js";

/**
 * The platform's background time: `begin` asks for it and answers its handle,
 * or none where the platform refused it; `end` gives that handle back; and
 * `timeLeft` reads how much longer the platform keeps the app running.
 */
export interface RenewalHold<Handle> {
  readonly begin: () => Handle | undefined;
  readonly end: (hold: Handle) => void;
  readonly timeLeft: Effect.Effect<Duration.Duration>;
}

/**
 * A window's `whileFinishing` that runs a renewal inside one hold of `hold`'s,
 * given back however the renewal ends. Note that a hold the platform refused
 * gives the renewal no time at all, since nothing then keeps the app running
 * past the moment it leaves the foreground, whatever it reads now.
 */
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
