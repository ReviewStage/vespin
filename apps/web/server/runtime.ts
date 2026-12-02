import { vercelSandboxLayer } from "@repo/sandbox/vercel";
import type { NativeAgentSessions } from "@repo/service/agents/coder-host/runtime-sessions";
import { deploymentSandboxLayer } from "@repo/service/agents/deployment-sandboxes";
import { agentMachinesLayer } from "@repo/service/agents/machine/agent-machines";
import { agentSandboxDoors } from "@repo/service/agents/workspace-mcp/sandbox-door";
import { AfterResponse } from "@repo/service/http/after-response";
import { localRuntimeOverride } from "@repo/service/local/local-runtime-override";
import { sentryLayer, sentryQueueSent } from "@repo/service/observability/sentry";
import { type WebServices, type WebServicesError, webServices } from "@repo/service/runtime";
import { waitUntil } from "@vercel/functions";
import { type Context, Effect, Layer, ManagedRuntime } from "effect";
import { FetchHttpClient } from "effect/http";

let standing: ManagedRuntime.ManagedRuntime<WebServices, WebServicesError> | undefined;

const afterResponseLayer = Layer.succeed(AfterResponse, {
  keep: (work) => Effect.sync(() => waitUntil(runWeb(work).finally(sentryQueueSent))),
});

const sandboxLayer = deploymentSandboxLayer(
  vercelSandboxLayer.pipe(Layer.provide(FetchHttpClient.layer)),
  process.env,
);

function webLayer(): Layer.Layer<WebServices, WebServicesError> {
  const override = localRuntimeOverride(process.env);

  const services = Layer.provideMerge(
    webServices,
    Layer.mergeAll(sentryLayer(), afterResponseLayer, override.sandbox ?? sandboxLayer),
  );

  return override.modelCatalog === undefined
    ? services
    : Layer.provideMerge(Layer.fresh(override.modelCatalog), services);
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
