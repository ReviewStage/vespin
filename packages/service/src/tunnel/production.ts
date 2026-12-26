import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { SANDBOX_CALL, type SandboxRegistry, SandboxUnavailable } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { sessionRouteLock, throughPortProxy } from "../agents/held-port-proxy.js";
import { foldersOfSession, ownFolderOf } from "../agents/repository-folder.js";
import { sessionPlacedSandbox } from "../agents/sandbox-placement.js";
import { proxySocket } from "../agents/sandbox-port-proxy.js";
import { AgentSandbox, agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { relayReachedAgent } from "../agents/terminal/sandbox-reach.js";
import type { HostedEnvironment } from "../environment.js";
import { voiceSocket } from "../http/socket.js";
import {
  startTunnelBridge,
  TUNNEL_BRIDGE,
  tunnelBridgePath,
  tunnelBridgeStarted,
} from "./bridge.js";
import type { TunnelDependencies } from "./relay.js";

export type TunnelServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | AgentImage
  | HostedEnvironment
  | SandboxRegistry;

export const tunnelDependencies: Effect.Effect<TunnelDependencies, never, TunnelServices> =
  Effect.gen(function* () {
    const context = yield* Effect.context<TunnelServices>();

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
            Effect.flatMap(memberDb(userId), (db) => relayReachedAgent(db, agentId)),
            Option.map(({ sessionId }) => ({ sessionId })),
          ),
        ),
      open: (sessionId) => sandbox.open(sessionId),
      connect: (sessionId, running, bridge) =>
        Effect.gen(function* () {
          const sandboxes = yield* run(sessionPlacedSandbox(sessionId));

          const root = ownFolderOf(yield* run(foldersOfSession(sessionId)));

          if (!tunnelBridgeStarted(yield* sandboxes.run(running, startTunnelBridge(root)))) {
            return yield* new SandboxUnavailable({
              call: SANDBOX_CALL.CMD,
              detail: "the tunnel bridge did not start",
            });
          }

          const socket = yield* throughPortProxy(
            sandboxes,
            running,
            sessionRouteLock(sessionId, context),
            (proxy) => proxySocket(proxy, TUNNEL_BRIDGE.PORT, tunnelBridgePath(bridge)),
          );

          const voiced = yield* voiceSocket(socket);
          socket.resume();

          return voiced;
        }),
    };
  });
