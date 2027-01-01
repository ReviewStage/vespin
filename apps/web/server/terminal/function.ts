import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceSeams } from "@repo/database/models/workspace-seams";
import { agentImageFromDirectory } from "@repo/service/agents/base-snapshots";
import { agentSandboxLayer } from "@repo/service/agents/terminal/agent-sandbox";
import { auth } from "@repo/service/auth/auth";
import { authDeployment } from "@repo/service/auth/auth-deployment";
import { resolveHostedUserId, resolveRelayUserId } from "@repo/service/auth/bearer";
import { browserLiveDependencies } from "@repo/service/browser-live/production";
import { browserLiveServer, standBrowserLive } from "@repo/service/browser-live/service";
import type { RelayServer } from "@repo/service/http/relay-upgrade";
import { liveProcedures } from "@repo/service/live/live-procedures";
import { liveSocketServer, standLiveSocket } from "@repo/service/live/live-socket";
import { sentryQueueSent, standReported } from "@repo/service/observability/sentry";
import { hostedFetch } from "@repo/service/orpc/handler";
import { PageLinks } from "@repo/service/pages/page-links";
import { previewUpstreams } from "@repo/service/previews/preview-app";
import { previewSocketServer, standPreviewSocket } from "@repo/service/previews/preview-socket";
import type { WebServices } from "@repo/service/runtime";
import { tunnelDependencies } from "@repo/service/tunnel/production";
import { standTunnel, tunnelServer } from "@repo/service/tunnel/service";
import { waitUntil } from "@vercel/functions";
import { Effect, Layer, type Scope } from "effect";
import { runWeb } from "../runtime.js";

const agentImage = agentImageFromDirectory(dirname(fileURLToPath(import.meta.url)));

const deployment = authDeployment(process.env);

const ownOrigins: ReadonlySet<string> = new Set(deployment.ownOrigins);

interface StandOptions<Dependencies> {
  readonly server: RelayServer;
  readonly ownOrigins: ReadonlySet<string>;
  readonly resolveUserId: typeof resolveRelayUserId;
  readonly dependencies: Dependencies;
}

interface FunctionRelay<Dependencies, E> {
  readonly relay: () => RelayServer;
  readonly dependencies: Effect.Effect<Dependencies, E, WebServices>;
  readonly stand: (
    options: StandOptions<Dependencies>,
  ) => Effect.Effect<void, never, Scope.Scope | WebServices>;
}

function functionServer<Dependencies, E>({
  relay,
  dependencies,
  stand,
}: FunctionRelay<Dependencies, E>): () => RelayServer["server"] {
  let standing: RelayServer | undefined;

  const stood = (server: RelayServer) =>
    Effect.scoped(
      Effect.gen(function* () {
        yield* stand({
          server,
          ownOrigins,
          resolveUserId: resolveRelayUserId,
          dependencies: yield* dependencies,
        });

        return yield* Effect.never;
      }),
    );

  return () => {
    if (standing === undefined) {
      standing = relay();
      void standReported(runWeb, stood(standing));
    }

    return standing.server;
  };
}

export const tunnelFunctionServer = functionServer({
  relay: tunnelServer,
  dependencies: tunnelDependencies.pipe(Effect.provide(agentImage)),
  stand: standTunnel,
});

export const browserLiveFunctionServer = functionServer({
  relay: browserLiveServer,
  dependencies: browserLiveDependencies.pipe(Effect.provide(agentImage)),
  stand: standBrowserLive,
});

export const liveSocketFunctionServer = functionServer({
  relay: liveSocketServer,
  dependencies: Effect.sync(() => ({
    fetch: hostedFetch(
      {
        live: liveProcedures({
          resolveUserId: resolveHostedUserId,
          workspaces: workspaceSeams(auth.api),
        }),
      },
      resolveHostedUserId,
    ),
    origin: new URL(deployment.baseURL).origin,
    flush: Effect.sync(() => waitUntil(sentryQueueSent())),
  })),
  stand: ({ dependencies, ...options }) => standLiveSocket({ ...options, ...dependencies }),
});

export const previewSocketFunctionServer = functionServer({
  relay: previewSocketServer,
  dependencies: Effect.gen(function* () {
    return {
      sandbox: (yield* PageLinks).sandbox,
      upstream: yield* previewUpstreams({
        sandbox: agentSandboxLayer.pipe(Layer.provide(agentImage)),
      }),
    };
  }),
  stand: ({ server, dependencies }) => standPreviewSocket({ server, ...dependencies }),
});
