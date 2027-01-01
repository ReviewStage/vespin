import { Effect, type Scope } from "effect";
import { type CallCredential, resolvedCredential, retryOutcomeOf } from "./account-call.js";
import { AUTH_RETRY_OUTCOME } from "./auth-watch.js";
import type { OpenTerminalSocket, TerminalSocketOpening } from "./relay-socket.js";

const UNAUTHORIZED = 401;

const SWITCHING_PROTOCOLS = 101;

function answeredStatus(opening: TerminalSocketOpening): number | undefined {
  if ("socket" in opening) return SWITCHING_PROTOCOLS;

  return "refused" in opening ? opening.refused : undefined;
}

function handshakeHeader(credential: CallCredential): Effect.Effect<string | undefined> {
  return Effect.flatMap(resolvedCredential(credential), (current) =>
    current.authorization === undefined ? Effect.succeed(undefined) : current.authorization(),
  );
}

export function openedUnderCredential(
  credential: CallCredential,
  openSocket: OpenTerminalSocket,
  address: string,
): Effect.Effect<TerminalSocketOpening, never, Scope.Scope> {
  return Effect.gen(function* () {
    const current = yield* resolvedCredential(credential);

    if (current.authorization === undefined) return yield* openSocket(address, {});
    const header = yield* current.authorization();

    if (header === undefined) return { refused: UNAUTHORIZED } satisfies TerminalSocketOpening;
    const opening = yield* openSocket(address, { authorization: header });

    if (!("refused" in opening) || opening.refused !== UNAUTHORIZED) return opening;
    yield* Effect.ignore(current.renew?.() ?? Effect.void);
    const renewed = yield* handshakeHeader(credential);

    if (renewed === undefined || renewed === header) {
      current.watchRetry?.(AUTH_RETRY_OUTCOME.NOT_RENEWED);

      return opening;
    }

    const retried = yield* openSocket(address, { authorization: renewed });
    current.watchRetry?.(retryOutcomeOf(answeredStatus(retried)));

    return retried;
  });
}
