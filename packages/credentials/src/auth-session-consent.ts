import { SIGN_IN_FAILURE, type SignInFailure } from "@repo/features/words";
import { Effect, Result } from "effect";
import { Base64Url } from "effect/encoding";
import {
  LOOPBACK_CONSENT_CANCELED,
  type LoopbackConsent,
  type LoopbackConsentOptions,
  type LoopbackConsentOutcome,
  type OpenConsent,
} from "./consent.js";
import { codeChallenge, createCodeVerifier } from "./pkce.js";

const STATE_BYTES = 32;

export const AUTH_SESSION_REASON = {
  ALREADY_WAITING: "A sign-in is already open.",
  CHALLENGE: "Could not prepare a secure sign-in on this phone.",
  SHOWN: "Could not open the sign-in page.",
  OTHER_ADDRESS: "The sign-in page returned to an address that is not this app's.",
  OTHER_TRIP: "That sign-in was from an earlier attempt. Try again.",
} as const;

export const AUTH_SESSION_END = {
  REDIRECTED: "redirected",
  CLOSED: "closed",
} as const;

export type AuthSessionAnswer =
  | { readonly end: typeof AUTH_SESSION_END.REDIRECTED; readonly url: string }
  | { readonly end: typeof AUTH_SESSION_END.CLOSED };

export interface AuthSession {
  open(url: string, callbackUrl: string): Promise<AuthSessionAnswer>;
  dismiss(): void;
}

type CaughtRead =
  | { readonly code: string }
  | { readonly reason: string; readonly failure?: SignInFailure };

function stateOf(prefix: string | undefined): string {
  const random = Base64Url.encode(crypto.getRandomValues(new Uint8Array(STATE_BYTES)));

  return prefix ? `${prefix}.${random}` : random;
}

function readCaught(
  caught: string,
  trip: { readonly state: string; readonly callback: URL },
  refused: string,
): CaughtRead {
  const url = URL.canParse(caught) ? new URL(caught) : undefined;

  if (
    url === undefined ||
    url.origin !== trip.callback.origin ||
    url.pathname !== trip.callback.pathname
  ) {
    return { reason: AUTH_SESSION_REASON.OTHER_ADDRESS };
  }

  if (url.searchParams.get("state") !== trip.state) {
    return { reason: AUTH_SESSION_REASON.OTHER_TRIP };
  }

  const code = url.searchParams.get("code");

  if (url.searchParams.has("error") || !code) {
    return { reason: refused, failure: SIGN_IN_FAILURE.REFUSED };
  }

  return { code };
}

export function authSessionConsent(options: {
  readonly callbackUrl: string;
  readonly session: AuthSession;
}): OpenConsent {
  const callback = new URL(options.callbackUrl);
  let showing: symbol | undefined;

  return <Grant extends object>(trip: LoopbackConsentOptions<Grant>): LoopbackConsent<Grant> => {
    const own = Symbol("auth session trip");

    const release = Effect.sync(() => {
      if (showing === own) showing = undefined;
    });

    const show = Effect.fnUntraced(function* (): Effect.fn.Return<LoopbackConsentOutcome<Grant>> {
      const codeVerifier = createCodeVerifier();
      const state = stateOf(trip.statePrefix);
      const redirectUri = callback.href;
      const challenge = yield* Effect.result(codeChallenge(codeVerifier));

      if (Result.isFailure(challenge)) return { reason: AUTH_SESSION_REASON.CHALLENGE };
      const page = trip.authorizationUrl({ state, redirectUri, codeChallenge: challenge.success });

      const answer = yield* Effect.result(
        Effect.tryPromise(() => options.session.open(page, redirectUri)),
      ).pipe(Effect.ensuring(release));

      if (Result.isFailure(answer)) {
        return { reason: AUTH_SESSION_REASON.SHOWN, failure: SIGN_IN_FAILURE.BROWSER };
      }

      if (answer.success.end === AUTH_SESSION_END.CLOSED) {
        return { reason: LOOPBACK_CONSENT_CANCELED };
      }

      const read = readCaught(answer.success.url, { state, callback }, trip.reasons.refused);

      if ("reason" in read) return read;

      return yield* trip.exchange({ code: read.code, state, redirectUri, codeVerifier });
    });

    const run = Effect.fnUntraced(function* (): Effect.fn.Return<LoopbackConsentOutcome<Grant>> {
      if (showing !== undefined) return { reason: AUTH_SESSION_REASON.ALREADY_WAITING };
      showing = own;

      return yield* show().pipe(Effect.ensuring(release));
    });

    return {
      signInEffect: () => run(),
      cancel(): void {
        if (showing === own) options.session.dismiss();
      },
      reopen(): void {},
    };
  };
}
