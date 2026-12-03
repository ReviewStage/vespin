/**
 * install-initiator.ts -- who an install callback may tell why it was refused: the member who began the install, signed in to the browser that returned, and no one else.
 *
 * An integration's install callback (GitHub's, Sentry's, Slack's) is a
 * public address that spends a one-time state. Where the member who began
 * the install no longer manages the workspace, the landing's own word for
 * it (not permitted) would tell whoever holds the state that a live intent
 * stood and why it failed. So that word goes only to the initiator's own
 * session; any other browser lands as it would on an unusable state.
 */

import { Effect, Option } from "effect";
import type { SessionUserIdResolver } from "../http/http-effect.js";
import { sessionCredential } from "./session-credential.js";

/** The session read an install callback asks whose browser returned. */
export interface InstallCallbackSeams {
  readonly resolveSessionUserId: SessionUserIdResolver;
}

/** The two landings a refused initiator's callback chooses between, in the callback's own status set. */
export interface RefusedLanding<S> {
  readonly notPermitted: S;
  readonly expired: S;
}

/**
 * The account the browser's own session names, where it is the account
 * given; none for a browser signed in to another or to none. An auth service
 * that cannot answer names none rather than failing the callback.
 */
export function signedInAs(
  seams: InstallCallbackSeams,
  request: Request,
  userId: string,
): Effect.Effect<Option.Option<string>> {
  const credential = sessionCredential(request.headers);

  if (credential === undefined) return Effect.succeedNone;

  return seams.resolveSessionUserId(new Request(request.url, { headers: credential })).pipe(
    Effect.map(Option.filter((signedIn) => signedIn === userId)),
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning("the auth service read no session", failure), Option.none()),
    ),
  );
}

/** Where an install whose initiator no longer manages the workspace lands: not permitted for the initiator's own session, expired for any other browser. */
export function refusedInitiatorLanding<S>(
  seams: InstallCallbackSeams,
  request: Request,
  userId: string,
  landing: RefusedLanding<S>,
): Effect.Effect<S> {
  return Effect.map(signedInAs(seams, request, userId), (signedIn) =>
    Option.isSome(signedIn) ? landing.notPermitted : landing.expired,
  );
}
