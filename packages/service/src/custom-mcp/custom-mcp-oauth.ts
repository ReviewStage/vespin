/**
 * custom-mcp-oauth.ts -- a member's MCP server's OAuth sign-in, by the MCP authorization spec, through the official MCP SDK's own client.
 *
 * The SDK's `auth` does the whole of the spec: it reads the server's
 * protected resource metadata and its authorization server's, registers a
 * client where the member gave none and the server registers one
 * dynamically, and builds the authorization address with PKCE and the
 * resource indicator; given the code the browser brought back, it trades it
 * for the grant. Every request it makes goes out on the fetch it is handed,
 * which the procedures make the public fetch (`public-fetch.ts`), so an
 * authorization server stands where a member's server may.
 *
 * The SDK keeps nothing itself: it reads and writes what it needs through
 * the provider below, which holds the server's sealed credential as it was
 * opened (`custom-mcp-credential.ts`), and its caller seals what the SDK
 * left there once `auth` answers. The address the SDK would send the
 * browser to is kept rather than opened, since the member's own client
 * opens it.
 */

import { auth, type OAuthClientProvider } from "@modelcontextprotocol/client";
import { CUSTOM_MCP_ADD_FAILURE, type CustomMcpAddFailure } from "@repo/features/custom-mcp-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { DateTime, Effect, Option, Result, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import type { CustomMcpOAuthCredential } from "./custom-mcp-credential.js";
import { PublicAddressRefusal } from "./public-fetch.js";

/** What `auth` answers once a grant stands. */
const AUTHORIZED = "AUTHORIZED";

/** What `auth` answers once it built an authorization address to send the browser to. */
const REDIRECT = "REDIRECT";

const decodeAccessToken = Schema.decodeUnknownOption(
  Schema.Struct({ access_token: Schema.String }),
);

/** The credential as `auth` leaves it, and the authorization address it built, if it built one. */
interface Held {
  credential: CustomMcpOAuthCredential;
  authorizationUrl: URL | undefined;
}

function providerOver(held: Held, state: string, at: number): OAuthClientProvider {
  return {
    get redirectUrl() {
      return held.credential.redirectUrl;
    },
    get clientMetadata() {
      return {
        client_name: PRODUCT_NAME,
        redirect_uris: [held.credential.redirectUrl],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    },
    state: () => state,
    // SAFETY: the client is the one the SDK itself saved below, or the member's id and secret written in its own words.
    clientInformation: () =>
      held.credential.client as ReturnType<OAuthClientProvider["clientInformation"]>,
    saveClientInformation: (client) => {
      held.credential = { ...held.credential, client: { ...client } };
    },
    // SAFETY: the grant is the one the SDK itself saved below.
    tokens: () => held.credential.tokens as ReturnType<OAuthClientProvider["tokens"]>,
    saveTokens: (tokens) => {
      held.credential = { ...held.credential, tokens: { ...tokens }, issuedAt: at };
    },
    redirectToAuthorization: (url) => {
      held.authorizationUrl = url;
    },
    saveCodeVerifier: (verifier) => {
      held.credential = { ...held.credential, codeVerifier: verifier };
    },
    codeVerifier: () => {
      if (held.credential.codeVerifier === undefined) {
        throw new Error("no sign-in is under way for this server");
      }

      return held.credential.codeVerifier;
    },
  };
}

/** Why `auth` failed, as an add or a sign-in answers it. */
function signInFailure(cause: unknown): CustomMcpAddFailure {
  if (cause instanceof PublicAddressRefusal) return CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS;

  // Note that a fetch that never reached its host fails as a TypeError, where every refusal the SDK reads fails as its own error.
  return cause instanceof TypeError
    ? CUSTOM_MCP_ADD_FAILURE.UNREACHABLE
    : CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN;
}

interface Authorized {
  readonly answer: string;
  readonly held: Held;
}

function authorized(
  credential: CustomMcpOAuthCredential,
  url: string,
  state: string,
  code: { readonly code: string; readonly issuer: string | undefined } | undefined,
): Effect.Effect<Result.Result<Authorized, CustomMcpAddFailure>> {
  return Effect.gen(function* () {
    const fetchFn = yield* FetchHttpClient.Fetch;
    const at = (yield* DateTime.now).epochMilliseconds;
    const held: Held = { credential, authorizationUrl: undefined };
    const provider = providerOver(held, state, at);

    const answered = yield* Effect.result(
      Effect.tryPromise({
        try: () =>
          auth(provider, {
            serverUrl: url,
            fetchFn,
            ...(code === undefined
              ? undefined
              : {
                  authorizationCode: code.code,
                  ...(code.issuer === undefined ? undefined : { iss: code.issuer }),
                }),
          }),
        catch: (cause) => signInFailure(cause),
      }),
    );

    return Result.map(answered, (answer) => ({ answer, held }));
  });
}

/** A sign-in begun: the credential to seal while it waits on the browser, which holds the authorization address its begin step opens. */
export interface BegunSignIn {
  readonly credential: CustomMcpOAuthCredential;
}

/**
 * A sign-in begun for a server: its client registered where it holds none,
 * and the authorization address built, or why it could not begin.
 */
export function beginSignIn(
  credential: CustomMcpOAuthCredential,
  url: string,
  state: string,
): Effect.Effect<Result.Result<BegunSignIn, CustomMcpAddFailure>> {
  // Note that a sign-in begun again asks for a new grant, so the old one is dropped first, or `auth` would refresh it rather than open the browser.
  const { tokens: _tokens, issuedAt: _issuedAt, ...unsigned } = credential;

  return Effect.map(authorized(unsigned, url, state, undefined), (answered) =>
    Result.flatMap(answered, ({ answer, held }) =>
      answer === REDIRECT && held.authorizationUrl !== undefined
        ? Result.succeed({
            credential: { ...held.credential, authorizationUrl: held.authorizationUrl.href },
          })
        : Result.fail(CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN),
    ),
  );
}

/** A sign-in completed: the credential with its grant, to seal, and the grant's access token. */
export interface CompletedSignIn {
  readonly credential: CustomMcpOAuthCredential;
  readonly accessToken: string;
}

/** The code the browser brought back traded for the grant, or why it was not. */
export function completeSignIn(
  credential: CustomMcpOAuthCredential,
  url: string,
  state: string,
  code: string,
  issuer: string | undefined,
): Effect.Effect<Result.Result<CompletedSignIn, CustomMcpAddFailure>> {
  return Effect.map(authorized(credential, url, state, { code, issuer }), (answered) =>
    Result.flatMap(answered, ({ answer, held }) => {
      const { codeVerifier: _spent, authorizationUrl: _opened, ...signedIn } = held.credential;
      const token = Option.getOrUndefined(decodeAccessToken(signedIn.tokens));

      return answer === AUTHORIZED && token !== undefined
        ? Result.succeed({ credential: signedIn, accessToken: token.access_token })
        : Result.fail(CUSTOM_MCP_ADD_FAILURE.REFUSED);
    }),
  );
}

/** The state a refresh carries, which no authorization address is built with, since a refresh opens no browser. */
const NO_STATE = "refresh";

/** Why a grant did not refresh. */
export const REFRESH_FAILURE = {
  /** The grant no longer refreshes: the authorization server answered, and the member signs in again. */
  SIGN_IN_AGAIN: "sign-in-again",
  /** The authorization server was not reached, so nothing says the grant is gone; a later call asks again. */
  UNREACHABLE: "unreachable",
} as const;

export type RefreshFailure = (typeof REFRESH_FAILURE)[keyof typeof REFRESH_FAILURE];

/**
 * A server's grant refreshed: the credential with its new grant, and the
 * grant's access token; or why not, telling a grant that no longer
 * refreshes from an authorization server that was not reached.
 */
export function refreshGrant(
  credential: CustomMcpOAuthCredential,
  url: string,
): Effect.Effect<Result.Result<CompletedSignIn, RefreshFailure>> {
  return Effect.map(authorized(credential, url, NO_STATE, undefined), (answered) => {
    if (Result.isFailure(answered)) {
      const unreached =
        answered.failure === CUSTOM_MCP_ADD_FAILURE.UNREACHABLE ||
        answered.failure === CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS;

      return Result.fail(unreached ? REFRESH_FAILURE.UNREACHABLE : REFRESH_FAILURE.SIGN_IN_AGAIN);
    }

    const refreshed = answered.success.held.credential;
    const token = Option.getOrUndefined(decodeAccessToken(refreshed.tokens));

    // Note that `auth` answers a redirect where the grant would not refresh, as it begins a new sign-in in its place.
    return answered.success.answer === AUTHORIZED && token !== undefined
      ? Result.succeed({ credential: refreshed, accessToken: token.access_token })
      : Result.fail(REFRESH_FAILURE.SIGN_IN_AGAIN);
  });
}

const decodeLifetime = Schema.decodeUnknownOption(
  Schema.Struct({ access_token: Schema.String, expires_in: Schema.optionalKey(Schema.Number) }),
);

/** How long before a grant's own expiry it is refreshed, so a call never goes out on one about to lapse. */
const REFRESH_AHEAD_MS = 60_000;

/** The grant's access token where it still stands at `now`; none where it lapsed, or the server holds none. */
export function standingAccessToken(
  credential: CustomMcpOAuthCredential,
  now: number,
): string | undefined {
  const grant = Option.getOrUndefined(decodeLifetime(credential.tokens));

  if (grant === undefined) return undefined;

  if (grant.expires_in === undefined || credential.issuedAt === undefined) {
    return grant.access_token;
  }

  const lapses = credential.issuedAt + grant.expires_in * 1000 - REFRESH_AHEAD_MS;

  return now < lapses ? grant.access_token : undefined;
}
