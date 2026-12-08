import { vercelSandboxLayer } from "@repo/sandbox/vercel";
import type { NativeAgentSessions } from "@repo/service/agents/coder-host/runtime-sessions";
import { deploymentSandboxLayer } from "@repo/service/agents/deployment-sandboxes";
import { hostRoutedSandboxLayer } from "@repo/service/agents/host-routed-sandbox";
import { agentMachinesLayer } from "@repo/service/agents/machine/agent-machines";
import { hostSandboxLayer } from "@repo/service/agents/machine/host-sandbox";
import { agentSandboxDoors } from "@repo/service/agents/workspace-mcp/sandbox-door";
import { webSqlClient } from "@repo/service/db/sql-client";
import { hostedEnvironment } from "@repo/service/environment";
import { AfterResponse } from "@repo/service/http/after-response";
import { sentryLayer, sentryQueueSent } from "@repo/service/observability/sentry";
import { type WebServices, type WebServicesError, webServices } from "@repo/service/runtime";
import { waitUntil } from "@vercel/functions";
import { type Context, Effect, Layer, ManagedRuntime } from "effect";
import { FetchHttpClient } from "effect/http";
import { agentRepositoryCopiesLayer } from "./workflows/agent-copies.js";
import { workspaceDriveBuildsLayer } from "./workflows/drive-builds.js";

let standing: ManagedRuntime.ManagedRuntime<WebServices, WebServicesError> | undefined;

const afterResponseLayer = Layer.succeed(AfterResponse, {
  keep: (work) => Effect.sync(() => waitUntil(runWeb(work).finally(sentryQueueSent))),
});

const sandboxLayer = hostRoutedSandboxLayer(
  deploymentSandboxLayer(
    vercelSandboxLayer.pipe(Layer.provide(FetchHttpClient.layer)),
    process.env,
  ),
).pipe(
  Layer.provide(
    Layer.merge(
      webSqlClient,
      hostSandboxLayer.pipe(Layer.provide(Layer.merge(webSqlClient, hostedEnvironment))),
    ),
  ),
);

const driveBuildsLayer =
  process.env.VERCEL_DEPLOYMENT_ID === undefined
    ? Layer.empty
    : Layer.merge(workspaceDriveBuildsLayer, agentRepositoryCopiesLayer);

function webLayer(): Layer.Layer<WebServices, WebServicesError> {
  return Layer.provideMerge(
    webServices,
    Layer.mergeAll(sentryLayer(), afterResponseLayer, sandboxLayer, driveBuildsLayer),
  );
}

function webRuntime(): ManagedRuntime.ManagedRuntime<WebServices, WebServicesError> {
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
