import { NodeHttpClient } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import type { Agent } from "undici";

export const SERVICE_AGENT = { allowH2: false } as const satisfies Agent.Options;

export function serviceHttp(connect?: Agent.Options["connect"]) {
  const agent = Effect.acquireRelease(
    Effect.map(
      Effect.promise(() => import("undici")),
      (undici) =>
        new undici.Agent({
          ...SERVICE_AGENT,
          ...(connect === undefined ? undefined : { connect }),
        }),
    ),
    (opened) => Effect.promise(() => opened.destroy()),
  );

  return NodeHttpClient.layerUndiciNoDispatcher.pipe(
    Layer.provide(Layer.effect(NodeHttpClient.Dispatcher, agent)),
  );
}
