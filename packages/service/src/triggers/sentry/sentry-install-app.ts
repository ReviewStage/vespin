import type { DatabaseServices } from "@repo/database/core/query";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
} from "@repo/features/integration-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { isLowercaseUuid } from "@repo/wire";
import { Effect, Option, Redacted, Result, Schema } from "effect";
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
import { SentryApp, type SentryAppSettings } from "./sentry-app-config.js";

export const SENTRY_ORIGIN = "https://sentry.io";

const INSTALLED_QUERY = {
  CODE: "code",
  INSTALLATION_ID: "installationId",
  STATE: "state",
} as const;

const GRANT_CODE = /^[A-Za-z0-9_-]{1,128}$/u;

const AuthorizationAnswer = Schema.Struct({ token: Schema.String });

const VerifiedAnswer = Schema.Struct({
  organization: Schema.optionalKey(Schema.Struct({ slug: Schema.optionalKey(Schema.String) })),
});

const proveInstallation = Effect.fn("web/sentryProveInstallation")(function* (
  settings: SentryAppSettings,
  installationId: string,
  code: string,
): Effect.fn.Return<Option.Option<string>, ProofFailure, HttpClient.HttpClient> {
  const installation = `${SENTRY_ORIGIN}/api/0/sentry-app-installations/${installationId}/`;

  const authorized = yield* proofCall(
    HttpClientRequest.post(`${installation}authorizations/`).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe({
        grant_type: "authorization_code",
        code,
        client_id: settings.clientId,
        client_secret: Redacted.value(settings.clientSecret),
      }),
    ),
    AuthorizationAnswer,
  );

  const verified = yield* proofCall(
    HttpClientRequest.put(installation).pipe(
      HttpClientRequest.bearerToken(authorized.token),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJsonUnsafe({ status: "installed" }),
    ),
    VerifiedAnswer,
  );

  return Option.fromNullishOr(verified.organization?.slug);
});

const installedLanding = Effect.fn("web/sentryInstalledLanding")(function* (
  seams: InstallCallbackSeams,
  request: Request,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | SentryApp | HttpClient.HttpClient
> {
  const query = new URL(request.url).searchParams;

  const initiator = yield* installInitiator(
    seams,
    request,
    TRIGGER_PROVIDER.SENTRY,
    query.get(INSTALLED_QUERY.STATE),
  );

  if (Result.isFailure(initiator)) return initiator.failure;

  const code = query.get(INSTALLED_QUERY.CODE);
  const installationId = query.get(INSTALLED_QUERY.INSTALLATION_ID);

  if (
    code === null ||
    !GRANT_CODE.test(code) ||
    installationId === null ||
    !isLowercaseUuid(installationId)
  ) {
    return INTEGRATION_LANDING_STATUS.NOT_COMPLETED;
  }

  const app = yield* SentryApp;
  const settings = yield* Effect.result(app.workspaceSettings(initiator.success.organizationId));

  if (Result.isFailure(settings)) return INTEGRATION_LANDING_STATUS.UNAVAILABLE;

  return yield* linkedInstallLanding(
    TRIGGER_PROVIDER.SENTRY,
    initiator.success,
    Effect.map(proveInstallation(settings.success, installationId, code), (accountLabel) => ({
      externalId: installationId,
      ...Option.match(accountLabel, {
        onNone: () => ({}),
        onSome: (label) => ({ accountLabel: label }),
      }),
    })),
  );
});

export function sentryInstallApp(
  seams: InstallCallbackSeams,
): WebRoutes<DatabaseServices | SentryApp | HttpClient.HttpClient> {
  return triggerInstallApp(
    TRIGGER_PROVIDER.SENTRY,
    HOSTED_SERVICE_PATH.SENTRY_INSTALLED,
    (request) => installedLanding(seams, request),
  );
}
