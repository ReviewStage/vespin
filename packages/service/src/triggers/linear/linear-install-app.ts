import type { DatabaseServices } from "@repo/database/core/query";
import {
  INSTALLATION_LINK,
  linkIntegrationInstallation,
  spendIntegrationInstallIntent,
} from "@repo/database/models/integration-installation-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Duration, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import {
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import {
  INTEGRATION_REFUSED_LANDING,
  type InstallCallbackSeams,
  refusedInitiatorLanding,
  signedInAs,
} from "../../auth/install-initiator.js";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../../route.js";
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

const SEE_OTHER = 303;

const LINEAR_CALL_DEADLINE = Duration.seconds(10);

const LINEAR = INTEGRATION_PROVIDER.LINEAR;

const TokenAnswer = Schema.Struct({ access_token: Schema.String });

const OrganizationAnswer = Schema.Struct({
  data: Schema.Struct({
    organization: Schema.Struct({ id: Schema.String, name: Schema.String }),
  }),
});

const LINEAR_PROOF_FAILURE = {
  REFUSED: "refused",
  UNANSWERED: "unanswered",
} as const;

type LinearProofFailure = (typeof LINEAR_PROOF_FAILURE)[keyof typeof LINEAR_PROOF_FAILURE];

const LANDED_ON_PROOF_FAILURE = {
  [LINEAR_PROOF_FAILURE.REFUSED]: INTEGRATION_LANDING_STATUS.NOT_COMPLETED,
  [LINEAR_PROOF_FAILURE.UNANSWERED]: INTEGRATION_LANDING_STATUS.UNAVAILABLE,
} as const satisfies Readonly<Record<LinearProofFailure, IntegrationLandingStatus>>;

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

const requestOf = Effect.flatMap(HttpServerRequest.HttpServerRequest, (incoming) =>
  Effect.orDie(HttpServerRequest.toWeb(incoming)),
);

function linearCall<A>(
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Codec<A, unknown>,
): Effect.Effect<A, LinearProofFailure, HttpClient.HttpClient> {
  return Effect.flatMap(HttpClient.HttpClient, (client) =>
    client.execute(request).pipe(
      Effect.mapError(() => LINEAR_PROOF_FAILURE.UNANSWERED),
      Effect.flatMap((response) => {
        if (response.status >= HOSTED_HTTP_STATUS.INTERNAL_ERROR) {
          return Effect.fail(LINEAR_PROOF_FAILURE.UNANSWERED);
        }

        if (response.status < 200 || response.status >= 300) {
          return Effect.fail(LINEAR_PROOF_FAILURE.REFUSED);
        }

        return HttpClientResponse.schemaBodyJson(schema)(response).pipe(
          Effect.mapError(() => LINEAR_PROOF_FAILURE.REFUSED),
        );
      }),
      Effect.scoped,
      Effect.timeoutOrElse({
        duration: LINEAR_CALL_DEADLINE,
        orElse: () => Effect.fail(LINEAR_PROOF_FAILURE.UNANSWERED),
      }),
    ),
  );
}

const installedOrganization = Effect.fn("web/linearInstalledOrganization")(function* (
  settings: LinearAppSettings,
  code: string,
  redirectUri: string,
): Effect.fn.Return<LinearOrganization, LinearProofFailure, HttpClient.HttpClient> {
  const granted = yield* linearCall(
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

  const read = yield* linearCall(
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
  const state = query.get(CALLBACK_QUERY.STATE);

  if (state === null) return INTEGRATION_LANDING_STATUS.EXPIRED;

  const intent = yield* hostedStoreOrUnavailable(
    spendIntegrationInstallIntent(TRIGGER_PROVIDER.LINEAR, state),
  );

  if (Option.isNone(intent)) return INTEGRATION_LANDING_STATUS.EXPIRED;
  const { userId, organizationId } = intent.value;
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, organizationId));

  if (
    Option.isNone(workspace) ||
    !managesWorkspace(workspace.value) ||
    Option.isNone(yield* signedInAs(seams, request, userId))
  ) {
    return yield* refusedInitiatorLanding(seams, request, userId, INTEGRATION_REFUSED_LANDING);
  }

  const code = query.get(CALLBACK_QUERY.CODE);

  if (query.get(CALLBACK_QUERY.ERROR) !== null || code === null || !GRANT_CODE.test(code)) {
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const settings = yield* Effect.result((yield* LinearApp).workspaceSettings(organizationId));

  if (Result.isFailure(settings)) return INTEGRATION_LANDING_STATUS.UNAVAILABLE;

  const proven = yield* Effect.result(
    installedOrganization(settings.success, code, linearInstallCallback(url.origin)),
  );

  if (Result.isFailure(proven)) {
    yield* Effect.logWarning("Linear did not prove an installation", proven.failure);

    return LANDED_ON_PROOF_FAILURE[proven.failure];
  }

  const linked = yield* hostedStoreOrUnavailable(
    linkIntegrationInstallation({
      provider: TRIGGER_PROVIDER.LINEAR,
      externalId: proven.success.id,
      organizationId,
      userId,
      accountLabel: proven.success.name,
    }),
  );

  return linked === INSTALLATION_LINK.LINKED
    ? INTEGRATION_LANDING_STATUS.CONNECTED
    : INTEGRATION_LANDING_STATUS.ALREADY_CONNECTED;
});

const installedEndpoint = (seams: InstallCallbackSeams) =>
  Effect.gen(function* () {
    const request = yield* requestOf;

    const status = yield* installedLanding(seams, request).pipe(
      Effect.catch(() => Effect.succeed(INTEGRATION_LANDING_STATUS.UNAVAILABLE)),
    );

    return HttpServerResponse.redirect(integrationLandingPath(LINEAR, status), {
      status: SEE_OTHER,
    });
  });

export function linearInstallApp(
  seams: InstallCallbackSeams,
): WebRoutes<DatabaseServices | LinearApp | HttpClient.HttpClient> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, HOSTED_SERVICE_PATH.LINEAR_INSTALLED, installedEndpoint(seams)),
    hostedNotFoundRoute,
  );
}
