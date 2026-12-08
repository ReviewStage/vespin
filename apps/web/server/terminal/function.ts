import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceSeams } from "@repo/database/models/workspace-seams";
import { agentImageFromDirectory } from "@repo/service/agents/coder-host/agent-image";
import { agentSandboxLayer } from "@repo/service/agents/terminal/agent-sandbox";
import { auth } from "@repo/service/auth/auth";
import { authDeployment } from "@repo/service/auth/auth-deployment";
import { resolveHostedUserId, resolveRelayUserId } from "@repo/service/auth/bearer";
import { browserLiveDependencies } from "@repo/service/browser-live/production";
import { browserLiveServer, standBrowserLive } from "@repo/service/browser-live/service";
import type { RelayServer } from "@repo/service/http/relay-upgrade";
import { liveProcedures } from "@repo/service/live/live-procedures";
import { liveSocketServer, standLiveSocket } from "@repo/service/live/live-socket";
import { standReported } from "@repo/service/observability/sentry";
import { hostedFetch } from "@repo/service/orpc/handler";
import { PageLinks } from "@repo/service/pages/page-links";
import { previewUpstreams } from "@repo/service/previews/preview-app";
import { previewSocketServer, standPreviewSocket } from "@repo/service/previews/preview-socket";
import { relayDependencies } from "@repo/service/terminal/production";
import { standTerminalRelay, terminalRelayServer } from "@repo/service/terminal/service";
import { tunnelDependencies } from "@repo/service/tunnel/production";
import { standTunnel, tunnelServer } from "@repo/service/tunnel/service";
import { Effect, Layer } from "effect";
import { runWeb } from "../runtime.js";

const agentImage = agentImageFromDirectory(dirname(fileURLToPath(import.meta.url)));

let standingTerminal: RelayServer | undefined;

let standingTunnel: RelayServer | undefined;

let standingBrowser: RelayServer | undefined;

let standingLive: RelayServer | undefined;

let standingPreview: RelayServer | undefined;

function standTerminal(relay: RelayServer): void {
  void standReported(
    runWeb,
    Effect.scoped(
      Effect.gen(function* () {
        const dependencies = yield* relayDependencies.pipe(Effect.provide(agentImage));
        yield* standTerminalRelay({
          server: relay,
          ownOrigins: new Set(authDeployment(process.env).ownOrigins),
          resolveUserId: resolveRelayUserId,
          dependencies,
        });

        return yield* Effect.never;
      }),
    ),
  );
}

function standTunnelOn(tunnel: RelayServer): void {
  void standReported(
    runWeb,
    Effect.scoped(
      Effect.gen(function* () {
        const dependencies = yield* tunnelDependencies.pipe(Effect.provide(agentImage));
        yield* standTunnel({
          server: tunnel,
          ownOrigins: new Set(authDeployment(process.env).ownOrigins),
          resolveUserId: resolveRelayUserId,
          dependencies,
        });

        return yield* Effect.never;
      }),
    ),
  );
}

function standBrowser(live: RelayServer): void {
  void standReported(
    runWeb,
    Effect.scoped(
      Effect.gen(function* () {
        const dependencies = yield* browserLiveDependencies.pipe(Effect.provide(agentImage));
        yield* standBrowserLive({
          server: live,
          ownOrigins: new Set(authDeployment(process.env).ownOrigins),
          resolveUserId: resolveRelayUserId,
          dependencies,
        });

        return yield* Effect.never;
      }),
    ),
  );
}

function standLive(live: RelayServer): void {
  const deployment = authDeployment(process.env);
  void standReported(
    runWeb,
    Effect.scoped(
      Effect.gen(function* () {
        yield* standLiveSocket({
          server: live,
          ownOrigins: new Set(deployment.ownOrigins),
          resolveUserId: resolveRelayUserId,
          fetch: hostedFetch({
            live: liveProcedures({
              resolveUserId: resolveHostedUserId,
              workspaces: workspaceSeams(auth.api),
            }),
          }),
          origin: new URL(deployment.baseURL).origin,
        });

        return yield* Effect.never;
      }),
    ),
  );
}

function standPreview(preview: RelayServer): void {
  void standReported(
    runWeb,
    Effect.scoped(
      Effect.gen(function* () {
        yield* standPreviewSocket({
          server: preview,
          sandbox: (yield* PageLinks).sandbox,
          upstream: yield* previewUpstreams({
            sandbox: agentSandboxLayer.pipe(Layer.provide(agentImage)),
          }),
        });

        return yield* Effect.never;
      }),
    ),
  );
}

export function terminalFunctionServer() {
  if (standingTerminal === undefined) {
    standingTerminal = terminalRelayServer();
    standTerminal(standingTerminal);
  }

  return standingTerminal.server;
}

export function tunnelFunctionServer() {
  if (standingTunnel === undefined) {
    standingTunnel = tunnelServer();
    standTunnelOn(standingTunnel);
  }

  return standingTunnel.server;
}

export function browserLiveFunctionServer() {
  if (standingBrowser === undefined) {
    standingBrowser = browserLiveServer();
    standBrowser(standingBrowser);
  }

  return standingBrowser.server;
}

export function liveSocketFunctionServer() {
  if (standingLive === undefined) {
    standingLive = liveSocketServer();
    standLive(standingLive);
  }

  return standingLive.server;
}

export function previewSocketFunctionServer() {
  if (standingPreview === undefined) {
    standingPreview = previewSocketServer();
    standPreview(standingPreview);
  }

  return standingPreview.server;
}
