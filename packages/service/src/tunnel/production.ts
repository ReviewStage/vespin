import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { TUNNEL_KIND } from "@repo/features/sandbox-tunnel-wire";
import { SANDBOX_CALL, type SandboxRegistry, SandboxUnavailable } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import type { AgentImage } from "../agents/coder-host/agent-image.js";
import { sessionRouteLock, throughPortProxy } from "../agents/held-port-proxy.js";
import { foldersOfSession, ownFolderOf } from "../agents/repository-folder.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../agents/repository-sandbox-contract.js";
import { sessionPlacedSandbox } from "../agents/sandbox-placement.js";
import { proxySocket } from "../agents/sandbox-port-proxy.js";
import { AgentSandbox, agentSandboxLayer } from "../agents/terminal/agent-sandbox.js";
import { relayReachedAgent } from "../agents/terminal/sandbox-reach.js";
import type { HostedEnvironment } from "../environment.js";
import { voiceSocket } from "../http/socket.js";
import {
  startTunnelBridge,
  TUNNEL_BRIDGE,
  type TunnelBridge,
  tunnelBridgePath,
  tunnelBridgeStarted,
} from "./bridge.js";
import type { TunnelDependencies } from "./relay.js";

export function bridgeIn(root: string, bridge: TunnelBridge): TunnelBridge {
  return bridge.kind === TUNNEL_KIND.MIRROR
    ? {
        ...bridge,
        workspace: bridge.workspace && root === REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE,
      }
    : bridge;
}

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
            (proxy) =>
              proxySocket(proxy, TUNNEL_BRIDGE.PORT, tunnelBridgePath(bridgeIn(root, bridge))),
          );

          const voiced = yield* voiceSocket(socket);
          socket.resume();

          return voiced;
        }),
    };
  });
