import type { DatabaseServices } from "@repo/database/core/query";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
} from "@repo/features/integration-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { Effect, Redacted, Result, Schema } from "effect";
import { type HttpClient, HttpClientRequest } from "effect/http";
import type { InstallCallbackSeams } from "../../auth/install-initiator.js";
import type { HostedRefusal } from "../../http/http-effect.js";
import type { WebRoutes } from "../../route.js";
import {
  installInitiator,
  linkedInstallLanding,
  type ProofFailure,
  proofCall,
  triggerInstallApp,
} from "../trigger-install-landing.js";
import { LinearApp, type LinearAppSettings } from "./linear-app-config.js";

const LINEAR_AUTHORIZE_URL = "https://linear.app/oauth/authorize";

const LINEAR_TOKEN_URL = "https://api.linear.app/oauth/token";

const LINEAR_GRAPHQL_URL = "https://api.linear.app/graphql";

const LINEAR_SCOPES = ["read"] as const;

const AUTHORIZE_QUERY = {
  CLIENT_ID: "client_id",
  REDIRECT_URI: "redirect_uri",
  RESPONSE_TYPE: "response_type",
  SCOPE: "scope",
  STATE: "state",
  ACTOR: "actor",
  PROMPT: "prompt",
} as const;

const CALLBACK_QUERY = {
  CODE: "code",
  STATE: "state",
  ERROR: "error",
} as const;

const ORGANIZATION_QUERY = "query { organization { id name } }";

const GRANT_CODE = /^[A-Za-z0-9._~-]{1,256}$/u;

const TokenAnswer = Schema.Struct({ access_token: Schema.String });

const OrganizationAnswer = Schema.Struct({
  data: Schema.Struct({
    organization: Schema.Struct({ id: Schema.String, name: Schema.String }),
  }),
});

interface LinearOrganization {
  readonly id: string;
  readonly name: string;
}

export function linearInstallCallback(origin: string): string {
  return new URL(HOSTED_SERVICE_PATH.LINEAR_INSTALLED, origin).toString();
}

export function linearAuthorizeUrl(clientId: string, state: string, redirectUri: string): string {
  const url = new URL(LINEAR_AUTHORIZE_URL);
  url.searchParams.set(AUTHORIZE_QUERY.CLIENT_ID, clientId);
  url.searchParams.set(AUTHORIZE_QUERY.REDIRECT_URI, redirectUri);
  url.searchParams.set(AUTHORIZE_QUERY.RESPONSE_TYPE, "code");
  url.searchParams.set(AUTHORIZE_QUERY.SCOPE, LINEAR_SCOPES.join(","));
  url.searchParams.set(AUTHORIZE_QUERY.STATE, state);
  url.searchParams.set(AUTHORIZE_QUERY.ACTOR, "app");
  url.searchParams.set(AUTHORIZE_QUERY.PROMPT, "consent");

  return url.toString();
}

const installedOrganization = Effect.fn("web/linearInstalledOrganization")(function* (
  settings: LinearAppSettings,
  code: string,
  redirectUri: string,
): Effect.fn.Return<LinearOrganization, ProofFailure, HttpClient.HttpClient> {
  const granted = yield* proofCall(
    HttpClientRequest.post(LINEAR_TOKEN_URL).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyUrlParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: settings.clientId,
        client_secret: Redacted.value(settings.clientSecret),
      }),
    ),
    TokenAnswer,
  );

  const read = yield* proofCall(
    HttpClientRequest.post(LINEAR_GRAPHQL_URL).pipe(
      HttpClientRequest.bearerToken(granted.access_token),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe({ query: ORGANIZATION_QUERY }),
    ),
    OrganizationAnswer,
  );

  return read.data.organization;
});

const installedLanding = Effect.fn("web/linearInstalledLanding")(function* (
  seams: InstallCallbackSeams,
  request: Request,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | LinearApp | HttpClient.HttpClient
> {
  const url = new URL(request.url);
  const query = url.searchParams;

  const initiator = yield* installInitiator(
    seams,
    request,
    TRIGGER_PROVIDER.LINEAR,
    query.get(CALLBACK_QUERY.STATE),
  );

  if (Result.isFailure(initiator)) return initiator.failure;

  const code = query.get(CALLBACK_QUERY.CODE);

  if (query.get(CALLBACK_QUERY.ERROR) !== null || code === null || !GRANT_CODE.test(code)) {
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const settings = yield* Effect.result(
    (yield* LinearApp).workspaceSettings(initiator.success.organizationId),
  );

  if (Result.isFailure(settings)) return INTEGRATION_LANDING_STATUS.UNAVAILABLE;

  return yield* linkedInstallLanding(
    TRIGGER_PROVIDER.LINEAR,
    initiator.success,
    Effect.map(
      installedOrganization(settings.success, code, linearInstallCallback(url.origin)),
      ({ id, name }) => ({ externalId: id, accountLabel: name }),
    ),
  );
});

export function linearInstallApp(
  seams: InstallCallbackSeams,
): WebRoutes<DatabaseServices | LinearApp | HttpClient.HttpClient> {
  return triggerInstallApp(
    TRIGGER_PROVIDER.LINEAR,
    HOSTED_SERVICE_PATH.LINEAR_INSTALLED,
    (request) => installedLanding(seams, request),
  );
}
