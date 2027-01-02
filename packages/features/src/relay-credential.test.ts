import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { AUTH_RETRY_OUTCOME, type AuthRetryOutcome } from "./auth-watch.js";
import { openedUnderCredential } from "./relay-credential.js";
import type { TerminalSocketOpening } from "./relay-socket.js";

const REFUSED = { refused: 401 } as const;

it.effect.each<{
  readonly retried: TerminalSocketOpening;
  readonly renews: boolean;
  readonly outcome: AuthRetryOutcome;
}>([
  {
    retried: { socket: { arrivals: Stream.empty, send: () => Effect.void } },
    renews: true,
    outcome: AUTH_RETRY_OUTCOME.RECOVERED,
  },
  { retried: REFUSED, renews: true, outcome: AUTH_RETRY_OUTCOME.REFUSED },
  { retried: { unreachable: true }, renews: true, outcome: AUTH_RETRY_OUTCOME.NETWORK },
  { retried: REFUSED, renews: false, outcome: AUTH_RETRY_OUTCOME.NOT_RENEWED },
])("a socket refused under its first token tells how its retry ended: $outcome", (given) =>
  Effect.gen(function* () {
    const told: AuthRetryOutcome[] = [];
    let authorization = "Bearer first";

    const opening = yield* openedUnderCredential(
      {
        authorization: () => Effect.sync(() => authorization),
        renew: () =>
          Effect.sync(() => {
            if (given.renews) authorization = "Bearer second";
          }),
        watchRetry: (outcome) => told.push(outcome),
      },
      (_address, headers) =>
        Effect.succeed(headers["authorization"] === "Bearer second" ? given.retried : REFUSED),
      "wss://relay.test",
    );

    assert.deepEqual(opening, given.retried);
    assert.deepEqual(told, [given.outcome]);
  }),
);
