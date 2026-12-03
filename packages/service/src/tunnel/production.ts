import type { DatabaseServices } from "@repo/database/core/query";
import { Sandbox } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { connectPty } from "../agents/sandbox-pty.js";
import { AgentSandbox, agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { relayReachedAgent } from "../agents/terminal/sandbox-reach.js";
import type { TunnelDependencies } from "./relay.js";

export type TunnelServices = DatabaseServices | HttpClient.HttpClient | AgentImage | Sandbox;

export const tunnelDependencies: Effect.Effect<TunnelDependencies, never, TunnelServices> =
  Effect.gen(function* () {
    const context = yield* Effect.context<TunnelServices>();
    const sandboxes = yield* Sandbox;

    const run = <A, E>(effect: Effect.Effect<A, E, TunnelServices>) =>
      Effect.provideContext(effect, context);

    const sandbox = yield* Effect.provide(
      Effect.gen(function* () {
        return yield* AgentSandbox;
      }),
      agentSandboxLayer,
    );

    return {
      reach: (userId, agentId) =>
        run(
          Effect.map(
            relayReachedAgent(userId, agentId),
            Option.map(({ sessionId }) => ({ sessionId })),
          ),
        ),
      open: (sessionId) => sandbox.open(sessionId),
      connect: (shell) => connectPty(sandboxes, shell),
    };
  });
