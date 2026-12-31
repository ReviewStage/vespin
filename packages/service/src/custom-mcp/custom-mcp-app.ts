import {
  type HeldCustomMcpServer,
  readCustomMcpSignIn,
} from "@repo/database/models/custom-mcp-server-store";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { CUSTOM_MCP_CALLBACK_QUERY, CUSTOM_MCP_STATUS } from "@repo/features/custom-mcp-wire";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { PREVIEW_SIGN_IN } from "@repo/features/preview-sign-in";
import { failureKind } from "@repo/runtime/effect";
import { HTTP_METHOD } from "@repo/wire";
import { Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { type InstallCallbackSeams, signedInAs } from "../auth/install-initiator.js";
import type { HostedEnvironment } from "../environment.js";
import {
  HOSTED_REFUSAL,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { type SetupSettleServices, settleCustomMcpAsks } from "../inbox/setup-asks.js";
import { hostedKeyRing } from "../orpc/base.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  ClientMetadataOrigins,
  callbackUrlOf,
  clientMetadataOf,
  clientMetadataUrlOf,
} from "./custom-mcp-oauth.js";
import {
  CUSTOM_MCP_BEGIN_TO,
  customMcpBeginTarget,
  settleCustomMcpSignIn,
} from "./custom-mcp-servers.js";
import { onPublicFetch } from "./public-fetch.js";

const SEE_OTHER = 303;

const SIGN_IN_PAGE = "/sign-in";

function landed(status: IntegrationLandingStatus): HttpServerResponse.HttpServerResponse {
  return HttpServerResponse.redirect(integrationLandingPath(undefined, status), {
    status: SEE_OTHER,
  });
}

const signInOf = (state: string | null) =>
  state === null ? Effect.undefined : hostedStoreOrUnavailable(readCustomMcpSignIn(state));

const browserAccountOf = (
  seams: InstallCallbackSeams,
  request: Request,
  signIn: HeldCustomMcpServer | undefined,
) =>
  signIn === undefined
    ? Effect.undefined
    : Effect.map(signedInAs(seams, request, signIn.userId), Option.getOrUndefined);

const beginEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* Effect.orDie(
      Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
    );

    const address = new URL(request.url);
    const state = address.searchParams.get(CUSTOM_MCP_CALLBACK_QUERY.STATE);
    const ring = yield* hostedKeyRing;
    const browserAccount = yield* browserAccountOf(seams, request, yield* signInOf(state));
    const target = yield* customMcpBeginTarget(ring, state, browserAccount);

    switch (target.to) {
      case CUSTOM_MCP_BEGIN_TO.AUTHORIZATION:
        return HttpServerResponse.redirect(target.url, { status: SEE_OTHER });
      case CUSTOM_MCP_BEGIN_TO.SIGN_IN: {
        const here = `${address.pathname}${address.search}`;
        const query = new URLSearchParams({ [PREVIEW_SIGN_IN.RETURN_PARAM]: here });

        return HttpServerResponse.redirect(`${SIGN_IN_PAGE}?${query}`, { status: SEE_OTHER });
      }

      case CUSTOM_MCP_BEGIN_TO.LANDING:
        return landed(target.status);
    }
  }).pipe(Effect.catch(() => Effect.succeed(landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE))));

const callbackEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* Effect.orDie(
      Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
    );

    const query = new URL(request.url).searchParams;
    const state = query.get(CUSTOM_MCP_CALLBACK_QUERY.STATE);
    const ring = yield* hostedKeyRing;
    const signIn = yield* signInOf(state);

    const status = yield* onPublicFetch(
      settleCustomMcpSignIn(ring, {
        browserAccount: yield* browserAccountOf(seams, request, signIn),
        state,
        code: query.get(CUSTOM_MCP_CALLBACK_QUERY.CODE),
        issuer: query.get(CUSTOM_MCP_CALLBACK_QUERY.ISSUER),
        error: query.get(CUSTOM_MCP_CALLBACK_QUERY.ERROR),
      }),
    );

    if (
      status === INTEGRATION_LANDING_STATUS.CONNECTED &&
      signIn?.status === CUSTOM_MCP_STATUS.SIGN_IN
    ) {
      yield* settleCustomMcpAsks(signIn, signIn.name);
    }

    return landed(status);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning("custom MCP sign-in callback failed", {
          failureKind: failureKind(failure),
        }),
        landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE),
      ),
    ),
  );

export function customMcpApp(
  seams: InstallCallbackSeams,
): WebRoutes<SetupSettleServices | HostedEnvironment> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_BEGIN,
      beginEndpoint(seams),
    ),
    HttpRouter.add(
      ANY_METHOD,
      HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_CONNECTED,
      callbackEndpoint(seams),
    ),
    hostedNotFoundRoute,
  );
}

const CLIENT_METADATA_HEADERS = {
  "x-content-type-options": "nosniff",
  "cache-control": "public, max-age=3600",
} as const;

const clientMetadataEndpoint = Effect.gen(function* () {
  const request = yield* Effect.orDie(
    Effect.flatMap(HttpServerRequest.HttpServerRequest, HttpServerRequest.toWeb),
  );

  const { origin } = new URL(request.url);
  const origins = yield* ClientMetadataOrigins;

  if (!origins.has(origin)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return HttpServerResponse.jsonUnsafe(
    { client_id: clientMetadataUrlOf(origin), ...clientMetadataOf(callbackUrlOf(origin)) },
    { headers: CLIENT_METADATA_HEADERS },
  );
});

export function customMcpClientMetadataApp(): WebRoutes<never> {
  return Layer.mergeAll(
    HttpRouter.add(
      HTTP_METHOD.GET,
      HOSTED_SERVICE_PATH.ACCOUNT_CUSTOM_MCP_SERVERS_CLIENT_METADATA,
      hostedRefusing(clientMetadataEndpoint),
    ),
    hostedNotFoundRoute,
  );
}
