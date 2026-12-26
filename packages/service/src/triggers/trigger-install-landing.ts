import type { DatabaseServices } from "@repo/database/core/query";
import {
  INSTALLATION_LINK,
  linkIntegrationInstallation,
  spendIntegrationInstallIntent,
} from "@repo/database/models/integration-installation-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import {
  INTEGRATION_LANDING_STATUS,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import type { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { managesWorkspace } from "@repo/features/workspace-role";
import { Duration, Effect, Layer, Option, Result, type Schema } from "effect";
import {
  HttpClient,
  type HttpClientRequest,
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
} from "../auth/install-initiator.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

export type InstalledTrigger = typeof TRIGGER_PROVIDER.LINEAR | typeof TRIGGER_PROVIDER.SENTRY;

export const PROOF_FAILURE = {
  REFUSED: "refused",
  UNANSWERED: "unanswered",
} as const;

export type ProofFailure = (typeof PROOF_FAILURE)[keyof typeof PROOF_FAILURE];

const LANDED_ON_PROOF_FAILURE = {
  [PROOF_FAILURE.REFUSED]: INTEGRATION_LANDING_STATUS.NOT_COMPLETED,
  [PROOF_FAILURE.UNANSWERED]: INTEGRATION_LANDING_STATUS.UNAVAILABLE,
} as const satisfies Readonly<Record<ProofFailure, IntegrationLandingStatus>>;

const PROOF_CALL_DEADLINE = Duration.seconds(10);

const SEE_OTHER = 303;

export function proofCall<A>(
  request: HttpClientRequest.HttpClientRequest,
  schema: Schema.Codec<A, unknown>,
): Effect.Effect<A, ProofFailure, HttpClient.HttpClient> {
  return Effect.flatMap(HttpClient.HttpClient, (client) =>
    client.execute(request).pipe(
      Effect.mapError(() => PROOF_FAILURE.UNANSWERED),
      Effect.flatMap((response) => {
        if (response.status >= HOSTED_HTTP_STATUS.INTERNAL_ERROR) {
          return Effect.fail(PROOF_FAILURE.UNANSWERED);
        }

        if (response.status < 200 || response.status >= 300) {
          return Effect.fail(PROOF_FAILURE.REFUSED);
        }

        return HttpClientResponse.schemaBodyJson(schema)(response).pipe(
          Effect.mapError(() => PROOF_FAILURE.REFUSED),
        );
      }),
      Effect.scoped,
      Effect.timeoutOrElse({
        duration: PROOF_CALL_DEADLINE,
        orElse: () => Effect.fail(PROOF_FAILURE.UNANSWERED),
      }),
    ),
  );
}

export interface InstallInitiator {
  readonly userId: string;
  readonly organizationId: string;
}

export const installInitiator = Effect.fn("web/triggerInstallInitiator")(function* (
  seams: InstallCallbackSeams,
  request: Request,
  provider: InstalledTrigger,
  state: string | null,
): Effect.fn.Return<
  Result.Result<InstallInitiator, IntegrationLandingStatus>,
  HostedRefusal,
  DatabaseServices
> {
  if (state === null) return Result.fail(INTEGRATION_LANDING_STATUS.EXPIRED);

  const intent = yield* hostedStoreOrUnavailable(spendIntegrationInstallIntent(provider, state));

  if (Option.isNone(intent)) return Result.fail(INTEGRATION_LANDING_STATUS.EXPIRED);
  const { userId, organizationId } = intent.value;
  const workspace = yield* hostedStoreOrUnavailable(workspaceOf(userId, organizationId));

  if (
    Option.isNone(workspace) ||
    !managesWorkspace(workspace.value) ||
    Option.isNone(yield* signedInAs(seams, request, userId))
  ) {
    return Result.fail(
      yield* refusedInitiatorLanding(seams, request, userId, INTEGRATION_REFUSED_LANDING),
    );
  }

  return Result.succeed({ userId, organizationId });
});

export interface ProvenInstallation {
  readonly externalId: string;
  readonly accountLabel?: string | undefined;
}

export const linkedInstallLanding = Effect.fn("web/triggerLinkedInstallLanding")(function* (
  provider: InstalledTrigger,
  initiator: InstallInitiator,
  proving: Effect.Effect<ProvenInstallation, ProofFailure, HttpClient.HttpClient>,
): Effect.fn.Return<
  IntegrationLandingStatus,
  HostedRefusal,
  DatabaseServices | HttpClient.HttpClient
> {
  const proven = yield* Effect.result(proving);

  if (Result.isFailure(proven)) {
    yield* Effect.logWarning("The provider did not prove an installation", {
      provider,
      failure: proven.failure,
    });

    return LANDED_ON_PROOF_FAILURE[proven.failure];
  }

  const linked = yield* hostedStoreOrUnavailable(
    linkIntegrationInstallation({ provider, ...initiator, ...proven.success }),
  );

  return linked === INSTALLATION_LINK.LINKED
    ? INTEGRATION_LANDING_STATUS.CONNECTED
    : INTEGRATION_LANDING_STATUS.ALREADY_CONNECTED;
});

export function triggerInstallApp<R>(
  provider: InstalledTrigger,
  path: HttpRouter.PathInput,
  landing: (request: Request) => Effect.Effect<IntegrationLandingStatus, HostedRefusal, R>,
): WebRoutes<R> {
  const endpoint = Effect.gen(function* () {
    const request = yield* Effect.flatMap(HttpServerRequest.HttpServerRequest, (incoming) =>
      Effect.orDie(HttpServerRequest.toWeb(incoming)),
    );

    const status = yield* landing(request).pipe(
      Effect.catch(() => Effect.succeed(INTEGRATION_LANDING_STATUS.UNAVAILABLE)),
    );

    return HttpServerResponse.redirect(integrationLandingPath(provider, status), {
      status: SEE_OTHER,
    });
  });

  return Layer.mergeAll(HttpRouter.add(ANY_METHOD, path, endpoint), hostedNotFoundRoute);
}
