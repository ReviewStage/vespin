import type { DatabaseServices } from "@repo/database/core/query";
import {
  activeUnmigratedSandboxNames,
  unrecordedActiveAgentSessionIds,
} from "@repo/database/models/agent-session-sandboxes";
import { SandboxRegistry, type SandboxRegistryService } from "@repo/sandbox";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Config, Effect, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { nameBeforeRecorded } from "../agents/agent-sandbox-open.js";
import { deploymentSandboxNamespaceKnown } from "../agents/deployment-sandboxes.js";
import { DRIVE_TO_DISK, drivesSorted } from "../agents/drive-era.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { DATABASE_ENVIRONMENT } from "../db/index.js";
import { HostedEnvironment } from "../environment.js";
import {
  bearerMatchesSecret,
  errorResponse,
  HOSTED_API_ERROR,
  HOSTED_HTTP_STATUS,
  jsonResponse,
} from "../http/http.js";
import { effectPassthrough, hostedNotFoundRoute } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { MAINTENANCE_ORPHANED_DRIVES_PATH, ORPHANED_DRIVE_SWEEP } from "./maintenance-bounds.js";

interface OrphanedDriveSweep {
  readonly deleting: boolean;
  readonly listed: number;
  readonly kept: number;
  readonly orphaned: readonly string[];
  readonly unknown: readonly string[];
  readonly deleted: number;
}

const DEPLOYMENT_KEYS = [
  AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT,
  AUTH_DEPLOYMENT_ENVIRONMENT.DEPLOYMENT_HOST,
  DATABASE_ENVIRONMENT.URL,
] as const;

const deploymentNamespaceRead = Effect.map(
  Effect.forEach(DEPLOYMENT_KEYS, (key) =>
    Effect.map(Config.option(Config.String(key)), (value) => [key, Option.getOrUndefined(value)]),
  ),
  (pairs) => deploymentSandboxNamespaceKnown(Object.fromEntries(pairs)),
);

const orphanedDrivesSwept = Effect.fn("web/orphanedDrivesSwept")(function* (
  registry: SandboxRegistryService,
  deleting: boolean,
) {
  const api = yield* registry.cloud(SANDBOX_PROVIDER.VERCEL);
  const listed = api.capabilities.volumes ? yield* api.volumeNames : [];

  const home = { provider: SANDBOX_PROVIDER.VERCEL, namespace: registry.namespace };

  const sorted = drivesSorted(listed, {
    namespace: registry.namespace,
    sandboxNames: [
      ...(yield* activeUnmigratedSandboxNames(home)),
      ...(yield* unrecordedActiveAgentSessionIds(home)).map(
        (sessionId) => `${registry.namespace}${nameBeforeRecorded(sessionId)}`,
      ),
    ],
  });

  const deletes = deleting
    ? yield* Effect.forEach(
        sorted.orphaned,
        (name) =>
          api.deleteVolume(name).pipe(
            Effect.as(true),
            Effect.catch((failure) =>
              Effect.as(
                Effect.logWarning(`an orphaned drive was not deleted: ${failure.message}`),
                false,
              ),
            ),
          ),
        { concurrency: DRIVE_TO_DISK.DELETES_AT_ONCE },
      )
    : [];

  const sweep: OrphanedDriveSweep = {
    deleting,
    listed: listed.length,
    kept: sorted.kept.length,
    orphaned: sorted.orphaned,
    unknown: sorted.unknown,
    deleted: deletes.filter(Boolean).length,
  };

  yield* Effect.logInfo(
    `orphaned drives: ${sweep.orphaned.length} of ${sweep.listed}, ${sweep.deleted} deleted`,
  );

  return sweep;
});

const orphanedDriveSweepEffect = /* @__PURE__ */ Effect.fn("web/orphanedDriveSweepEffect")(
  function* (
    request: Request,
  ): Effect.fn.Return<Response, unknown, DatabaseServices | HostedEnvironment | SandboxRegistry> {
    if (request.method !== "POST") {
      return errorResponse(
        HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED,
        HOSTED_API_ERROR.METHOD_NOT_ALLOWED,
      );
    }

    const { cronSecret } = yield* HostedEnvironment;

    if (cronSecret === undefined) {
      return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
    }

    if (!bearerMatchesSecret(request, cronSecret)) {
      return errorResponse(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN);
    }

    const registry = yield* SandboxRegistry;
    const namespace = yield* deploymentNamespaceRead;

    if (namespace === undefined || namespace !== registry.namespace) {
      yield* Effect.logError("the orphaned-drive sweep cannot tell its own deployment's drives");

      return errorResponse(HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE, HOSTED_API_ERROR.UNAVAILABLE);
    }

    const deleting =
      new URL(request.url).searchParams.get(ORPHANED_DRIVE_SWEEP.DELETE_PARAMETER) ===
      ORPHANED_DRIVE_SWEEP.DELETE_VALUE;

    return jsonResponse(HOSTED_HTTP_STATUS.OK, yield* orphanedDrivesSwept(registry, deleting));
  },
);

export function orphanedDriveSweepApp(): WebRoutes<
  DatabaseServices | HostedEnvironment | SandboxRegistry
> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      MAINTENANCE_ORPHANED_DRIVES_PATH,
      effectPassthrough(orphanedDriveSweepEffect),
    ),
    hostedNotFoundRoute,
  );
}
