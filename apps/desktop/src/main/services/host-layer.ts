import { randomUUID } from "node:crypto";
import os from "node:os";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import type { LoopbackConsentOptions } from "@repo/credentials";
import { loopbackConsent } from "@repo/credentials/node";
import { deviceConcernsLayer } from "@repo/device/concerns";
import { armedWatchLayer, mirrorPlatform } from "@repo/device/node";
import type { ServiceReach } from "@repo/features";
import { PRODUCT_PLATFORM } from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
import { listenOnLoopbackOverNet, openTerminalSocketOverWs } from "@repo/features/node";
import { FirstDrawn, GateWatch, type SecretCipher as SecretCipherSeam } from "@repo/host";
import { serviceReachLayer } from "@repo/host/client";
import {
  ALL_HOST_PLATFORM_CONCERNS,
  AppIdentity,
  type DuplicateGatewayMethod,
  type DuplicateHostAct,
  Environment,
  ExternalOpener,
  type HostAssemblyTag,
  hostAssemblyLayer,
  hostKernelLayer,
  IdSource,
  LoopbackListener,
  MirrorPlatform,
  oauthAccountSourceLayer,
  PlatformLoopStalls,
  PlatformSuspends,
  RunMode,
  reporterLayer,
  SecretCipher,
  ServiceOrigin,
  SignInConsent,
  StateRoot,
  TerminalSocket,
} from "@repo/host/effect";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { nodeSqliteDriverLayer } from "@repo/host/node";
import { ConfigProvider, Effect, Layer, Queue, Stream } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { net, powerMonitor } from "electron";
import { computerUseHelperLayer } from "../native/computer-use";
import { thisMacHostLayer } from "../native/this-mac-host";
import type { DesktopConfig } from "./desktop-config";
import { hostedConnection } from "./hosted-connection";
import { keptCollectionsInUtilityProcess } from "./kept-collections";
import { launchDrawn, watchLaunchGate } from "./launch-trace";
import { mainLoopStalls } from "./main-loop-stalls";
import { matchMirrorsInUtilityProcess } from "./mirror-matching";
import { mainSentryTracer } from "./telemetry-service";

interface HostSeamDependencies {
  config: DesktopConfig;
  cipher: SecretCipherSeam;
}

const machineSleeps = Stream.callback<boolean>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const slept = () => Queue.offerUnsafe(queue, true);
      const woke = () => Queue.offerUnsafe(queue, false);
      powerMonitor.on("suspend", slept);
      powerMonitor.on("resume", woke);

      return () => {
        powerMonitor.removeListener("suspend", slept);
        powerMonitor.removeListener("resume", woke);
      };
    }),
    (stop) => Effect.sync(stop),
  ),
);

function hostSeamLayersFor(dependencies: HostSeamDependencies) {
  const { config, cipher } = dependencies;
  const { runMode } = config;

  const consent = Layer.succeed(SignInConsent, {
    open: <Grant extends object>(options: LoopbackConsentOptions<Grant>) =>
      loopbackConsent({ ...options, isOnline: () => net.isOnline() }),
  });

  return Layer.mergeAll(
    Layer.succeed(StateRoot, config.stateRoot),
    Layer.succeed(RunMode, runMode),
    Layer.succeed(AppIdentity, {
      appVersion: config.appVersion,
      packaged: config.packaged,
      platform: PRODUCT_PLATFORM.DESKTOP,
      deviceZone: readerZone,
    }),
    Layer.succeed(Environment, ConfigProvider.fromEnvRecord(config.environment)),
    Layer.succeed(ServiceOrigin, config.hostedServiceBaseUrl),
    Layer.succeed(IdSource, { create: () => randomUUID() }),
    Layer.succeed(ExternalOpener, { open: (url) => config.openExternal(url) }),
    Layer.succeed(PlatformLoopStalls, mainLoopStalls),
    Layer.succeed(PlatformSuspends, machineSleeps),
    reporterLayer(config.report),
    Layer.effect(
      LocalDatabaseDriver,
      Effect.gen(function* () {
        const driver = yield* LocalDatabaseDriver;

        return {
          ...driver,
          collections: keptCollectionsInUtilityProcess(config.resourceDirectory),
        };
      }),
    ).pipe(Layer.provide(nodeSqliteDriverLayer)),
    Layer.succeed(TerminalSocket, openTerminalSocketOverWs),
    Layer.succeed(LoopbackListener, listenOnLoopbackOverNet),
    Layer.effect(
      MirrorPlatform,
      Effect.map(matchMirrorsInUtilityProcess(config.resourceDirectory), (matcher) => ({
        ...mirrorPlatform(os.homedir()),
        tracer: mainSentryTracer,
        matcher,
      })),
    ),
    deviceConcernsLayer,
    thisMacHostLayer({
      stateRoot: config.stateRoot,
      appVersion: config.appVersion,
      packaged: config.packaged,
      host: config.flavor.host,
      appName: config.flavor.appName,
    }),
    Layer.provide(
      oauthAccountSourceLayer,
      Layer.merge(Layer.succeed(SecretCipher, cipher), consent),
    ),
    Layer.succeed(GateWatch, watchLaunchGate),
    Layer.succeed(FirstDrawn, launchDrawn),
  );
}

export function hostAssemblyLayerFor(
  dependencies: HostSeamDependencies,
): Layer.Layer<HostAssemblyTag | ServiceReach, DuplicateGatewayMethod | DuplicateHostAct> {
  const seams = hostSeamLayersFor(dependencies);

  const spawning = Layer.provideMerge(
    NodeChildProcessSpawner.layer,
    Layer.mergeAll(NodeFileSystem.layer.pipe(Layer.provide(armedWatchLayer)), NodePath.layer),
  );

  return Layer.provide(
    hostAssemblyLayer(ALL_HOST_PLATFORM_CONCERNS),
    Layer.mergeAll(
      Layer.provideMerge(hostKernelLayer, seams),
      Layer.provideMerge(computerUseHelperLayer(), spawning),
      FetchHttpClient.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, hostedConnection.fetch)),
      ),
    ),
  ).pipe(Layer.provideMerge(serviceReachLayer));
}
