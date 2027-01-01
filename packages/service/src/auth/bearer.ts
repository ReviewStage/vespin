import { isAPIError } from "better-auth/api";
import type { Cause } from "effect";
import { Effect, Option, Predicate } from "effect";
import {
  isRecord,
  text,
  type UnparsedWireValue,
  unparsedWire,
  type WireBoundaryInput,
} from "../core.js";
import { poolConnections } from "../db/index.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { RelayCredential } from "../http/relay-upgrade.js";
import { AUTH_FAILURE, authFailed } from "../observability/rejections.js";
import { auth } from "./auth.js";
import { USER_INFO_CLIENT_CLAIM } from "./auth-policy.js";
import {
  BearerCallers,
  CALLER_SPAN,
  type OAuthUserInfo,
  type UserInfoEndpoint,
} from "./bearer-callers.js";
import { resolveBrowserSessionUserId } from "./browser-session.js";
import { connectionHeld } from "./caller-connection.js";
import { CREDENTIAL_HEADER, sessionCredential } from "./session-credential.js";

export type { OAuthUserInfo, UserInfoEndpoint } from "./bearer-callers.js";

const RELAY_PAGE_BASE = "http://localhost/";

const USER_INFO_SPAN = {
  NAME: "auth.userInfo",
  POOL_TOTAL: "caller.pool.total",
  POOL_IDLE: "caller.pool.idle",
} as const;

const CALLER_CREDENTIAL = { BEARER: "bearer", COOKIE: "cookie", NONE: "none" } as const;

const JOSE_CODE = { PREFIX: "ERR_J", KEY_SET_TIMEOUT: "ERR_JWKS_TIMEOUT" } as const;

export type SessionEndpoint = (input: {
  headers: Headers;
}) => Effect.Effect<Option.Option<string>, Cause.UnknownError>;

export function oauthUserInfoFromAuthAnswer(value: UnparsedWireValue): OAuthUserInfo | undefined {
  if (!isRecord(value)) return undefined;
  const sub = text(value.sub);
  const clientId = text(value[USER_INFO_CLIENT_CLAIM]);

  if (!sub) return undefined;

  return clientId ? { sub, clientId } : { sub };
}

function refusedToken(failure: Cause.UnknownError): boolean {
  const thrown = failure.cause;

  if (isAPIError(thrown)) {
    return (
      thrown.statusCode < HOSTED_HTTP_STATUS.INTERNAL_ERROR &&
      thrown.statusCode !== HOSTED_HTTP_STATUS.TOO_MANY_REQUESTS
    );
  }

  if (!(thrown instanceof Error) || !("code" in thrown) || !Predicate.isString(thrown.code)) {
    return false;
  }

  return thrown.code.startsWith(JOSE_CODE.PREFIX) && thrown.code !== JOSE_CODE.KEY_SET_TIMEOUT;
}

export function hostedUserId(
  request: Request,
  userInfo: UserInfoEndpoint,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  return userIdForAuthorization(request.headers.get(CREDENTIAL_HEADER.AUTHORIZATION), userInfo);
}

function userIdForAuthorization(
  value: string | null | undefined,
  userInfo: UserInfoEndpoint,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  const authorization = value?.trim();

  if (!authorization) return Effect.succeedNone;

  return userInfo({ headers: new Headers({ authorization }) }).pipe(
    Effect.map((identity) => Option.fromUndefinedOr(identity?.sub || undefined)),
    Effect.catchIf(refusedToken, () => Effect.succeedNone),
    Effect.tap((caller) =>
      Option.isNone(caller) ? authFailed(AUTH_FAILURE.INVALID_TOKEN) : Effect.void,
    ),
    Effect.tapError(() => authFailed(AUTH_FAILURE.UNAVAILABLE)),
  );
}

export function requestUserId(
  request: Request,
  userInfo: UserInfoEndpoint,
  session: SessionEndpoint,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  if (request.headers.has(CREDENTIAL_HEADER.AUTHORIZATION)) {
    return Effect.andThen(
      Effect.annotateCurrentSpan(CALLER_SPAN.CREDENTIAL, CALLER_CREDENTIAL.BEARER),
      hostedUserId(request, userInfo),
    );
  }

  const cookie = sessionCredential(request.headers);

  if (cookie === undefined) {
    return Effect.as(
      Effect.annotateCurrentSpan(CALLER_SPAN.CREDENTIAL, CALLER_CREDENTIAL.NONE),
      Option.none(),
    );
  }

  return Effect.andThen(
    Effect.annotateCurrentSpan(CALLER_SPAN.CREDENTIAL, CALLER_CREDENTIAL.COOKIE),
    session({ headers: cookie }),
  );
}

export function relayUserId(
  credential: RelayCredential,
  userInfo: UserInfoEndpoint,
  session: SessionEndpoint,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  if ("bearer" in credential) return userIdForAuthorization(credential.bearer, userInfo);
  const page = new Request(RELAY_PAGE_BASE, { headers: credential.page });

  return requestUserId(page, userInfo, session);
}

const askedUserInfo: UserInfoEndpoint = (input) =>
  Effect.gen(function* () {
    const connections = poolConnections() ?? { total: 0, idle: 0 };

    yield* Effect.annotateCurrentSpan({
      [USER_INFO_SPAN.POOL_TOTAL]: connections.total,
      [USER_INFO_SPAN.POOL_IDLE]: connections.idle,
    });

    return yield* Effect.tryPromise(async () => {
      // SAFETY: Better Auth hands back its parsed userinfo answer as structured-clone data; the wire guards below validate the selected field.
      const answer = (await auth.api.oauth2UserInfo(input)) as WireBoundaryInput;

      return oauthUserInfoFromAuthAnswer(unparsedWire(answer));
    });
  }).pipe(Effect.withSpan(USER_INFO_SPAN.NAME));

const hostedUserInfo: UserInfoEndpoint = (input) =>
  Effect.flatMap(Effect.serviceOption(BearerCallers), (kept) =>
    Option.isSome(kept) ? kept.value.through(askedUserInfo)(input) : askedUserInfo(input),
  ).pipe(
    Effect.tap((identity) =>
      identity === undefined ? Effect.void : connectionHeld(identity.clientId, identity.sub),
    ),
  );

export function resolveHostedUserId(
  request: Request,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  return requestUserId(request, hostedUserInfo, resolveBrowserSessionUserId).pipe(
    Effect.withSpan(CALLER_SPAN.NAME),
  );
}

export function resolveHostedBearerUserId(
  request: Request,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  return hostedUserId(request, hostedUserInfo).pipe(Effect.withSpan(CALLER_SPAN.NAME));
}

export function resolveRelayUserId(
  credential: RelayCredential,
): Effect.Effect<Option.Option<string>, Cause.UnknownError> {
  return relayUserId(credential, hostedUserInfo, resolveBrowserSessionUserId).pipe(
    Effect.withSpan(CALLER_SPAN.NAME),
  );
}
