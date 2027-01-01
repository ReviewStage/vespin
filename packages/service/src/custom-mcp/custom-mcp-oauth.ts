import {
  auth,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  OAuthError,
  OAuthErrorCode,
} from "@modelcontextprotocol/client";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { CUSTOM_MCP_ADD_FAILURE, type CustomMcpAddFailure } from "@repo/features/custom-mcp-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Context, DateTime, Effect, Option, Result, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { authDeployment } from "../auth/auth-deployment.js";
import { loopbackHost } from "../local/local-server-guard.js";
import type { CustomMcpOAuthCredential } from "./custom-mcp-credential.js";
import { PublicAddressRefusal } from "./public-fetch.js";

const AUTHORIZED = "AUTHORIZED";

const REDIRECT = "REDIRECT";

const decodeAccessToken = Schema.decodeUnknownOption(
  Schema.Struct({ access_token: Schema.String }),
);

export function callbackUrlOf(serviceUrl: string): string {
  return new URL(HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_CONNECTED, serviceUrl).href;
}

export function clientMetadataUrlOf(serviceUrl: string): string {
  return new URL(HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_CLIENT_METADATA, serviceUrl).href;
}

export function clientMetadataOf(redirectUrl: string): OAuthClientMetadata {
  return {
    client_name: PRODUCT_NAME,
    redirect_uris: [redirectUrl],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

export const ClientMetadataOrigins = Context.Reference<ReadonlySet<string>>(
  "custom-mcp/ClientMetadataOrigins",
  { defaultValue: () => new Set(authDeployment(process.env).ownOrigins) },
);

function hostedClientId(
  credential: CustomMcpOAuthCredential,
  origins: ReadonlySet<string>,
): string | undefined {
  const { origin, protocol, hostname } = new URL(credential.redirectUrl);
  const fetchable = origins.has(origin) && protocol === "https:" && !loopbackHost(hostname);

  return credential.pastedClient || !fetchable
    ? undefined
    : clientMetadataUrlOf(credential.redirectUrl);
}

interface Held {
  credential: CustomMcpOAuthCredential;
  authorizationUrl: URL | undefined;
}

function providerOver(
  held: Held,
  state: string,
  at: number,
  clientMetadataUrl: string | undefined,
): OAuthClientProvider {
  return {
    get redirectUrl() {
      return held.credential.redirectUrl;
    },
    get clientMetadata() {
      return clientMetadataOf(held.credential.redirectUrl);
    },
    ...(clientMetadataUrl === undefined ? undefined : { clientMetadataUrl }),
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

const OAUTH_ERROR_CODES: ReadonlySet<string> = new Set(Object.values(OAuthErrorCode));

const UNRECOGNIZED_OAUTH_ERROR = "unrecognized";

const HTTP_STATUS = /\b(?:status|HTTP) ([1-5]\d\d)\b/;

const SIGN_IN_REFUSAL = {
  THREW: "threw",
  REDIRECTED: "redirected",
  NO_ACCESS_TOKEN: "no-access-token",
} as const;

type SignInRefusalKind = (typeof SIGN_IN_REFUSAL)[keyof typeof SIGN_IN_REFUSAL];

export interface SignInRefusal {
  readonly failure: CustomMcpAddFailure;
  readonly kind: SignInRefusalKind;
  readonly errorName?: string;
  readonly oauthError?: string;
  readonly httpStatus?: number;
}

export function safeOAuthErrorCode(code: string | null | undefined): string | undefined {
  if (code === null || code === undefined) return undefined;

  return OAUTH_ERROR_CODES.has(code) ? code : UNRECOGNIZED_OAUTH_ERROR;
}

function signInFailure(cause: unknown): CustomMcpAddFailure {
  if (cause instanceof PublicAddressRefusal) return CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS;

  return cause instanceof TypeError
    ? CUSTOM_MCP_ADD_FAILURE.UNREACHABLE
    : CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN;
}

function thrownRefusal(cause: unknown): SignInRefusal {
  const failure = signInFailure(cause);

  if (!(cause instanceof Error)) return { failure, kind: SIGN_IN_REFUSAL.THREW };
  const oauthError = cause instanceof OAuthError ? safeOAuthErrorCode(cause.code) : undefined;
  const status = HTTP_STATUS.exec(cause.message)?.[1];

  return {
    failure,
    kind: SIGN_IN_REFUSAL.THREW,
    errorName: cause.name,
    ...(oauthError === undefined ? undefined : { oauthError }),
    ...(status === undefined ? undefined : { httpStatus: Number(status) }),
  };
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
): Effect.Effect<Result.Result<Authorized, SignInRefusal>> {
  return Effect.gen(function* () {
    const fetchFn = yield* FetchHttpClient.Fetch;
    const at = (yield* DateTime.now).epochMilliseconds;
    const held: Held = { credential, authorizationUrl: undefined };
    const clientMetadataUrl = hostedClientId(credential, yield* ClientMetadataOrigins);
    const provider = providerOver(held, state, at, clientMetadataUrl);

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
        catch: thrownRefusal,
      }),
    );

    return Result.map(answered, (answer) => ({ answer, held }));
  });
}

export interface BegunSignIn {
  readonly credential: CustomMcpOAuthCredential;
}

export function beginSignIn(
  credential: CustomMcpOAuthCredential,
  url: string,
  state: string,
): Effect.Effect<Result.Result<BegunSignIn, CustomMcpAddFailure>> {
  const { tokens: _tokens, issuedAt: _issuedAt, ...unsigned } = credential;

  return Effect.map(authorized(unsigned, url, state, undefined), (answered) =>
    Result.flatMap(
      Result.mapError(answered, ({ failure }) => failure),
      ({ answer, held }) =>
        answer === REDIRECT &&
        held.authorizationUrl !== undefined &&
        held.authorizationUrl.protocol === "https:"
          ? Result.succeed({
              credential: { ...held.credential, authorizationUrl: held.authorizationUrl.href },
            })
          : Result.fail(CUSTOM_MCP_ADD_FAILURE.NO_SIGN_IN),
    ),
  );
}

export interface CompletedSignIn {
  readonly credential: CustomMcpOAuthCredential;
  readonly accessToken: string;
}

export function completeSignIn(
  credential: CustomMcpOAuthCredential,
  url: string,
  state: string,
  code: string,
  issuer: string | undefined,
): Effect.Effect<Result.Result<CompletedSignIn, SignInRefusal>> {
  return Effect.map(authorized(credential, url, state, { code, issuer }), (answered) =>
    Result.flatMap(answered, ({ answer, held }) => {
      const { codeVerifier: _spent, authorizationUrl: _opened, ...signedIn } = held.credential;
      const token = Option.getOrUndefined(decodeAccessToken(signedIn.tokens));

      if (answer === AUTHORIZED && token !== undefined) {
        return Result.succeed({ credential: signedIn, accessToken: token.access_token });
      }

      return Result.fail({
        failure: CUSTOM_MCP_ADD_FAILURE.REFUSED,
        kind: answer === AUTHORIZED ? SIGN_IN_REFUSAL.NO_ACCESS_TOKEN : SIGN_IN_REFUSAL.REDIRECTED,
      });
    }),
  );
}

const NO_STATE = "refresh";

export const REFRESH_FAILURE = {
  SIGN_IN_AGAIN: "sign-in-again",
  UNREACHABLE: "unreachable",
} as const;

export type RefreshFailure = (typeof REFRESH_FAILURE)[keyof typeof REFRESH_FAILURE];

export function refreshGrant(
  credential: CustomMcpOAuthCredential,
  url: string,
): Effect.Effect<Result.Result<CompletedSignIn, RefreshFailure>> {
  return Effect.map(authorized(credential, url, NO_STATE, undefined), (answered) => {
    if (Result.isFailure(answered)) {
      const unreached =
        answered.failure.failure === CUSTOM_MCP_ADD_FAILURE.UNREACHABLE ||
        answered.failure.failure === CUSTOM_MCP_ADD_FAILURE.BLOCKED_ADDRESS;

      return Result.fail(unreached ? REFRESH_FAILURE.UNREACHABLE : REFRESH_FAILURE.SIGN_IN_AGAIN);
    }

    const refreshed = answered.success.held.credential;
    const token = Option.getOrUndefined(decodeAccessToken(refreshed.tokens));

    return answered.success.answer === AUTHORIZED && token !== undefined
      ? Result.succeed({ credential: refreshed, accessToken: token.access_token })
      : Result.fail(REFRESH_FAILURE.SIGN_IN_AGAIN);
  });
}

const decodeLifetime = Schema.decodeUnknownOption(
  Schema.Struct({ access_token: Schema.String, expires_in: Schema.optionalKey(Schema.Number) }),
);

const REFRESH_AHEAD_MS = 60_000;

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
