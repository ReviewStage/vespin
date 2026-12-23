import { randomBytes } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { oauthStateHash } from "@repo/database/models/oauth-state";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_NAME,
  type IntegrationLanding,
  type IntegrationLandingStatus,
  type IntegrationProvider,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { PREVIEW_SIGN_IN } from "@repo/features/preview-sign-in";
import { Effect, Layer, Option, Result } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import {
  browserAccount,
  type InstallCallbackSeams,
  signedInAs,
} from "../auth/install-initiator.js";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import {
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { type SetupSettleServices, settleSetupAsks } from "../inbox/setup-asks.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  accountIntegrationConnect,
  INTEGRATION_CONNECT_FAILURE,
  type IntegrationConnect,
} from "./integration-connect.js";
import type {
  IntegrationAccountKey,
  IntegrationConnectionRow,
  IntegrationStoreEffect,
} from "./integration-store.js";

const INTEGRATION_SIGN_IN_WINDOW_MS = 15 * 60 * 1000;

const INTEGRATION_CALLBACK_QUERY = { STATE: "state", ADD: "add" } as const;

const ADDING = "1";

const SIGN_IN_PAGE = "/sign-in";

const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const STATE_BYTES = 32;

const SUBJECT_BYTES = 24;

const SEE_OTHER = 303;

export interface IntegrationsAppSeams {
  resolveUserId: UserIdResolver;
  readConnections: (userId: string) => IntegrationStoreEffect<readonly IntegrationConnectionRow[]>;
  readSignIn: (state: string) => IntegrationStoreEffect<IntegrationConnectionRow | undefined>;
  beginSignIn: (
    userId: string,
    account: IntegrationAccountKey,
    state: string,
  ) => IntegrationStoreEffect<string | undefined>;
  completeSignIn: (
    userId: string,
    connectionName: string,
    stateHash: string,
    accountName?: string,
  ) => IntegrationStoreEffect<boolean>;
  endSignIn: (
    userId: string,
    connectionName: string,
    stateHash: string,
  ) => IntegrationStoreEffect<string | undefined>;
  deleteAccount: (
    account: Pick<IntegrationConnectionRow, "userId" | "connectionName" | "id">,
  ) => IntegrationStoreEffect<string | undefined>;
  fillLabel: (account: IntegrationConnectionRow, label: string) => IntegrationStoreEffect<void>;
  renameConnection: (
    userId: string,
    connectionName: string,
    label: string,
  ) => IntegrationStoreEffect<string | undefined>;
  mintSubject: () => string;
  mintState: () => string;
  now: () => number;
}

export type IntegrationAccountSeams = Omit<IntegrationsAppSeams, "resolveUserId">;

export type IntegrationsRouteSeams = IntegrationsAppSeams & InstallCallbackSeams;

export function mintIntegrationState(): string {
  return randomBytes(STATE_BYTES).toString("base64url");
}

export function mintIntegrationSubject(): string {
  return `app_acct_${randomBytes(SUBJECT_BYTES).toString("base64url")}`;
}

export function signInIssuedSince(now: number): number {
  return now - INTEGRATION_SIGN_IN_WINDOW_MS;
}

export function signInStands(
  seams: Pick<IntegrationsAppSeams, "now">,
  issuedAt: Date | undefined,
): boolean {
  return (
    issuedAt !== undefined && seams.now() - issuedAt.getTime() <= INTEGRATION_SIGN_IN_WINDOW_MS
  );
}

function integrationCallbackUrl(serviceUrl: string, state: string): string {
  const url = new URL(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED, serviceUrl);
  url.searchParams.set(INTEGRATION_CALLBACK_QUERY.STATE, state);

  return url.toString();
}

export function integrationBeginUrl(serviceUrl: string, state: string, adding: boolean): string {
  const url = new URL(HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_BEGIN, serviceUrl);
  url.searchParams.set(INTEGRATION_CALLBACK_QUERY.STATE, state);

  if (adding) url.searchParams.set(INTEGRATION_CALLBACK_QUERY.ADD, ADDING);

  return url.toString();
}

function landing({ provider, status }: IntegrationLanding): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.redirect(integrationLandingPath(provider, status), {
    status: SEE_OTHER,
  });
}

const BEGIN_TO = {
  AUTHORIZATION: "authorization",
  SIGN_IN: "sign-in",
  LANDING: "landing",
} as const;

type BeginTarget =
  | { readonly to: typeof BEGIN_TO.AUTHORIZATION; readonly url: string }
  | { readonly to: typeof BEGIN_TO.SIGN_IN }
  | ({ readonly to: typeof BEGIN_TO.LANDING } & IntegrationLanding);

const beginTarget = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: IntegrationsRouteSeams,
  request: Request,
): Effect.fn.Return<BeginTarget, HostedRefusal, DatabaseServices | IntegrationConnect> {
  const query = new URL(request.url).searchParams;
  const state = query.get(INTEGRATION_CALLBACK_QUERY.STATE);

  const landed = (status: IntegrationLandingStatus, provider?: IntegrationProvider) =>
    ({ to: BEGIN_TO.LANDING, provider, status }) as const;

  if (state === null || !STATE_PATTERN.test(state)) {
    return landed(INTEGRATION_LANDING_STATUS.EXPIRED);
  }

  const row = yield* hostedStoreOrUnavailable(seams.readSignIn(state));

  if (row === undefined) return landed(INTEGRATION_LANDING_STATUS.EXPIRED);

  if (!signInStands(seams, row.stateIssuedAt)) {
    return landed(INTEGRATION_LANDING_STATUS.EXPIRED, row.provider);
  }

  const signedIn = yield* browserAccount(seams, request);

  if (Option.isNone(signedIn) || signedIn.value !== row.userId) return { to: BEGIN_TO.SIGN_IN };

  const connector = (yield* hostedStoreOrUnavailable(accountIntegrationConnect(row.userId)))[
    row.provider
  ];

  if (!connector.configured) return landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE, row.provider);

  const prompt =
    query.get(INTEGRATION_CALLBACK_QUERY.ADD) === ADDING ? connector.addAccountPrompt : undefined;

  const authorized = yield* Effect.result(
    connector.authorize(
      row.connectSubject,
      integrationCallbackUrl(request.url, state),
      prompt !== undefined ? { prompt } : undefined,
    ),
  );

  if (Result.isFailure(authorized)) {
    yield* Effect.logWarning(
      `Vercel Connect could not begin a ${INTEGRATION_NAME[row.provider]} sign-in`,
      authorized.failure.message,
    );
    yield* hostedStoreOrUnavailable(
      seams.endSignIn(row.userId, row.connectionName, oauthStateHash(state)),
    );

    return landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE, row.provider);
  }

  return { to: BEGIN_TO.AUTHORIZATION, url: authorized.success.url };
});

const beginEndpoint = /* @__PURE__ */ Effect.fn("web/integrationBeginEndpoint")(function* (
  seams: IntegrationsRouteSeams,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest | DatabaseServices | IntegrationConnect
> {
  const request = yield* Effect.orDie(
    Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
  );

  const target = yield* beginTarget(seams, request).pipe(
    Effect.catch(() =>
      Effect.succeed({
        to: BEGIN_TO.LANDING,
        provider: undefined,
        status: INTEGRATION_LANDING_STATUS.UNAVAILABLE,
      } as const),
    ),
  );

  switch (target.to) {
    case BEGIN_TO.AUTHORIZATION:
      return HttpServerResponse.redirect(target.url, { status: SEE_OTHER });
    case BEGIN_TO.SIGN_IN: {
      const address = new URL(request.url);
      const here = `${address.pathname}${address.search}`;
      const query = new URLSearchParams({ [PREVIEW_SIGN_IN.RETURN_PARAM]: here });

      return HttpServerResponse.redirect(`${SIGN_IN_PAGE}?${query}`, { status: SEE_OTHER });
    }

    case BEGIN_TO.LANDING:
      return landing(target);
  }
});

const callbackLanding = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: IntegrationsRouteSeams,
  request: Request,
  state: string | null,
): Effect.fn.Return<IntegrationLanding, HostedRefusal, SetupSettleServices | IntegrationConnect> {
  const expired = { provider: undefined, status: INTEGRATION_LANDING_STATUS.EXPIRED } as const;

  if (state === null || !STATE_PATTERN.test(state)) return expired;
  const row = yield* hostedStoreOrUnavailable(seams.readSignIn(state));

  if (row === undefined) return expired;

  const landed = (status: IntegrationLandingStatus): IntegrationLanding => ({
    provider: row.provider,
    status,
  });

  if (!signInStands(seams, row.stateIssuedAt)) return landed(INTEGRATION_LANDING_STATUS.EXPIRED);

  if (Option.isNone(yield* signedInAs(seams, request, row.userId))) {
    return landed(INTEGRATION_LANDING_STATUS.EXPIRED);
  }

  const connector = (yield* hostedStoreOrUnavailable(accountIntegrationConnect(row.userId)))[
    row.provider
  ];

  if (!connector.configured) return landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE);
  const issued = yield* Effect.result(connector.token(row.connectSubject, { fresh: true }));

  if (Result.isFailure(issued)) {
    if (issued.failure.reason === INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED) {
      yield* hostedStoreOrUnavailable(
        seams.endSignIn(row.userId, row.connectionName, oauthStateHash(state)),
      );

      return landed(INTEGRATION_LANDING_STATUS.NOT_COMPLETED);
    }

    yield* Effect.logWarning(
      `Vercel Connect could not settle a ${INTEGRATION_NAME[row.provider]} sign-in`,
      issued.failure.message,
    );

    return landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE);
  }

  const completed = yield* hostedStoreOrUnavailable(
    seams.completeSignIn(
      row.userId,
      row.connectionName,
      oauthStateHash(state),
      issued.success.accountName,
    ),
  );

  if (completed) {
    yield* settleSetupAsks(row.userId, row.provider);
    yield* recordServerEvent(
      SERVER_EVENT.INTEGRATION_CONNECTION_CREATE,
      { userId: row.userId },
      {
        provider: row.provider,
      },
    );
  }

  return landed(
    completed ? INTEGRATION_LANDING_STATUS.CONNECTED : INTEGRATION_LANDING_STATUS.NOT_COMPLETED,
  );
});

const connectedEndpoint = /* @__PURE__ */ Effect.fn("web/integrationConnectedEndpoint")(function* (
  seams: IntegrationsRouteSeams,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest | SetupSettleServices | IntegrationConnect
> {
  const request = yield* Effect.orDie(
    Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
  );

  const state = new URL(request.url).searchParams.get(INTEGRATION_CALLBACK_QUERY.STATE);

  const landed = yield* callbackLanding(seams, request, state).pipe(
    Effect.catch(() =>
      Effect.succeed({ provider: undefined, status: INTEGRATION_LANDING_STATUS.UNAVAILABLE }),
    ),
  );

  return landing(landed);
});

export function integrationsApp(
  seams: IntegrationsRouteSeams,
): WebRoutes<SetupSettleServices | IntegrationConnect> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_BEGIN,
      beginEndpoint(seams),
    ),
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.ACCOUNT_INTEGRATIONS_CONNECTED,
      connectedEndpoint(seams),
    ),
    hostedNotFoundRoute,
  );
}
