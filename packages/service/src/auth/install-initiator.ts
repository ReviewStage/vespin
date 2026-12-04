import { Effect, Option } from "effect";
import type { SessionUserIdResolver } from "../http/http-effect.js";
import { sessionCredential } from "./session-credential.js";

export interface InstallCallbackSeams {
  readonly resolveSessionUserId: SessionUserIdResolver;
}

export interface RefusedLanding<S> {
  readonly notPermitted: S;
  readonly expired: S;
}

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
