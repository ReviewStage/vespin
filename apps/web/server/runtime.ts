import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandboxRegistryLayer } from "@repo/sandbox";
import { cloudSandboxEntries, vercelSnapshotsLayer } from "@repo/sandbox/provider";
import { vercelSandboxSessionsLayer } from "@repo/sandbox/vercel-usage";
import type { NativeAgentSessions } from "@repo/service/agents/coder-host/runtime-sessions";
import { deploymentSandboxLayer } from "@repo/service/agents/deployment-sandboxes";
import { agentMachinesLayer } from "@repo/service/agents/machine/agent-machines";
import {
  HostSandbox,
  hostSandboxEntry,
  hostSandboxLayer,
} from "@repo/service/agents/machine/host-sandbox";
import { SANDBOX_UNEXTENDED_CAP } from "@repo/service/agents/sandbox-lifetime";
import { agentSandboxDoors } from "@repo/service/agents/workspace-mcp/sandbox-door";
import { webSqlClient } from "@repo/service/db/sql-client";
import { hostedEnvironment } from "@repo/service/environment";
import { AfterResponse } from "@repo/service/http/after-response";
import { sentryLayer, sentryQueueSent } from "@repo/service/observability/sentry";
import {
  type WebServices,
  type WebServicesError,
  webLogger,
  webServices,
} from "@repo/service/runtime";
import { waitUntil } from "@vercel/functions";
import { type Context, Effect, Layer, ManagedRuntime } from "effect";
import { agentRepositoryCopiesLayer } from "./workflows/agent-copies.js";
import { agentSetupRecordsLayer } from "./workflows/agent-setups.js";
import { workspaceDriveBuildsLayer } from "./workflows/drive-builds.js";
import { hostSeedBuildsLayer } from "./workflows/seed-builds.js";
import { turnSettledStartsLayer } from "./workflows/turn-settled-starts.js";

const afterResponseLayer = Layer.succeed(AfterResponse, {
  keep: (work) => Effect.sync(() => waitUntil(runWeb(work).finally(sentryQueueSent))),
});

const HOST_IMAGE_FILE = "host-image.txt";

const hostImage = Effect.tryPromise(() =>
  readFile(join(dirname(fileURLToPath(import.meta.url)), HOST_IMAGE_FILE), "utf8"),
).pipe(Effect.map((pinned) => pinned.trim()));

const sandboxEntries = Effect.map(
  Effect.all([cloudSandboxEntries, HostSandbox]),
  ([clouds, host]) => [...clouds, hostSandboxEntry(host)],
);

const hostLayer = hostSandboxLayer(hostImage).pipe(
  Layer.provide(Layer.mergeAll(webSqlClient, hostedEnvironment)),
);

const registryLayer = sandboxRegistryLayer(sandboxEntries, {
  unextendedCap: SANDBOX_UNEXTENDED_CAP,
}).pipe(Layer.provide(hostLayer));

const sandboxLayer = Layer.mergeAll(
  deploymentSandboxLayer(registryLayer, process.env).pipe(Layer.provide(webSqlClient)),
  vercelSandboxSessionsLayer,
  vercelSnapshotsLayer,
  hostLayer,
);

type WebLayerError = WebServicesError | Layer.Error<typeof sandboxLayer>;

let standing: ManagedRuntime.ManagedRuntime<WebServices, WebLayerError> | undefined;

const driveBuildsLayer =
  process.env.VERCEL_DEPLOYMENT_ID === undefined
    ? Layer.empty
    : Layer.mergeAll(
        workspaceDriveBuildsLayer,
        agentRepositoryCopiesLayer,
        agentSetupRecordsLayer,
        hostSeedBuildsLayer,
        turnSettledStartsLayer,
      );

function webLayer(): Layer.Layer<WebServices, WebLayerError> {
  return webServices.pipe(
    Layer.provideMerge(Layer.mergeAll(afterResponseLayer, sandboxLayer, driveBuildsLayer)),
    Layer.provideMerge(Layer.merge(sentryLayer(), webLogger)),
  );
}

function webRuntime(): ManagedRuntime.ManagedRuntime<WebServices, WebLayerError> {
  standing ??= ManagedRuntime.make(webLayer());

  return standing;
}

export function runWeb<A, E>(effect: Effect.Effect<A, E, WebServices>): Promise<A> {
  return webRuntime().runPromise(effect);
}

export function webServicesWith(
  beside?: Layer.Layer<NativeAgentSessions, never, WebServices>,
): Promise<Context.Context<WebServices>> {
  return beside === undefined
    ? runWeb(Effect.context<WebServices>())
    : runWeb(Effect.provide(Effect.context<WebServices | NativeAgentSessions>(), beside));
}

export const webAgentSandboxDoor = agentSandboxDoors(runWeb, agentMachinesLayer({ run: runWeb }));

export function disposeWebRuntime(): Promise<void> {
  const ending = standing;
  standing = undefined;

  return ending === undefined ? Promise.resolve() : ending.dispose();
}
