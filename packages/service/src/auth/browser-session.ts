import { getSessionCookie } from "better-auth/cookies";
import type { Cause } from "effect";
import { Effect, Option } from "effect";
import { AUTH_FAILURE, authFailed } from "../observability/rejections.js";
import { auth } from "./auth.js";
import { SessionCookies } from "./session-cookies.js";
import { CREDENTIAL_HEADER } from "./session-credential.js";

interface SessionReader {
  readonly getSession: (input: {
    headers: Headers;
    returnHeaders: true;
    query?: { disableRefresh?: boolean };
  }) => Promise<{ headers: Headers; response: { user: { id: string } } | null }>;
}

export function browserSessionUserId(api: SessionReader) {
  return (input: { headers: Headers }): Effect.Effect<Option.Option<string>, Cause.UnknownError> =>
    Effect.gen(function* () {
      const place = yield* Effect.serviceOption(SessionCookies);
      const byCookie = !input.headers.has(CREDENTIAL_HEADER.AUTHORIZATION);
      const unkept = byCookie && Option.isNone(place);

      const answer = yield* Effect.tryPromise(() =>
        api.getSession({
          headers: input.headers,
          returnHeaders: true,
          ...(unkept && { query: { disableRefresh: true } }),
        }),
      );

      if (byCookie && Option.isSome(place)) place.value.kept.push(...answer.headers.getSetCookie());

      const caller = Option.fromNullishOr(answer.response?.user.id);

      if (Option.isNone(caller)) {
        if (!byCookie) yield* authFailed(AUTH_FAILURE.INVALID_TOKEN);
        else if (getSessionCookie(input.headers) !== null) {
          yield* authFailed(AUTH_FAILURE.INVALID_SESSION);
        }
      }

      return caller;
    }).pipe(Effect.tapError(() => authFailed(AUTH_FAILURE.UNAVAILABLE)));
}

export const resolveBrowserSessionUserId = browserSessionUserId(auth.api);
