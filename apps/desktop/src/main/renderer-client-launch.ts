import { Effect } from "effect";
import { type RendererClient, rendererClientAtLaunch } from "../renderer-client";

interface RendererClientLaunch {
  readonly client: RendererClient | undefined;
  readonly heldBy: number;
}

export const rendererClientLaunch = Effect.fnUntraced(function* (
  config: Parameters<typeof rendererClientAtLaunch>[0],
  queuedWrites: Effect.Effect<number | undefined>,
): Effect.fn.Return<RendererClientLaunch> {
  const client = rendererClientAtLaunch(config);

  if (client === undefined) return { client, heldBy: 0 };
  const queued = yield* queuedWrites;

  return queued === 0 ? { client, heldBy: 0 } : { client: undefined, heldBy: queued ?? 0 };
});
