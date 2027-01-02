import { randomUUID } from "node:crypto";
import os from "node:os";
import { NodeChildProcessSpawner, NodeFileSystem, NodePath } from "@effect/platform-node";
import type { LoopbackConsentOptions } from "@repo/credentials";
import { loopbackConsent } from "@repo/credentials/node";
import { deviceConcernsLayer } from "@repo/device/concerns";
import { armedWatchLayer, mirrorPlatform } from "@repo/device/node";
import type { ServiceReach } from "@repo/features";
import { PRODUCT_PLATFORM, productEventMachineOf } from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
import { listenOnLoopbackOverNet, openTerminalSocketOverWs } from "@repo/features/node";
import {
  EncryptedStorageUnavailable,
  FirstDrawn,
  GateWatch,
  type SecretCipher as SecretCipherSeam,
} from "@repo/host";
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
  RunMode,
  reporterLayer,
  SecretCipher,
  ServiceOrigin,
  SignInConsent,
  StateRoot,
  TerminalSocket,
} from "@repo/host/effect";
import type { SpawnKeptStoreProcess } from "@repo/host/kept-sqlite-remote";
import { LocalDatabaseDriver } from "@repo/host/local-database";
import { mirrorMatchInProcess } from "@repo/host/mirror-match-remote";
import { nodeSqliteDriverLayer } from "@repo/host/node";
import { type PortTable, told } from "@repo/host/port-table";
import { DEVICE_ARCH } from "@repo/wire";
import { ConfigProvider, Context, Deferred, Effect, Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { net } from "electron";
import { computerUseHelperLayer } from "./computer-use";
import type { HostPlace } from "./desktop-host";
import type { HostFacts, MainAnswers } from "./host-contract";
import { HOST_SCRIPT } from "./host-scripts";
import { hostedConnection } from "./hosted-connection";
import { accountDatabaseOverProcess, keptCollectionsOverProcess } from "./kept-collections";
import { type LoginItems, thisMacHostLayer } from "./this-mac-host";

export class KeptStoreProcess extends Context.Service<KeptStoreProcess, SpawnKeptStoreProcess>()(
  "@repo/desktop/KeptStoreProcess",
) {}

interface HostSeamDependencies {
  readonly facts: HostFacts;
  readonly place: HostPlace;
  readonly main: PortTable<MainAnswers>;
  readonly drawn: Deferred.Deferred<void>;
}

function mainCipher(main: PortTable<MainAnswers>): SecretCipherSeam {
  const asked = <Answer>(ask: () => Promise<Answer>) =>
    Effect.tryPromise({ try: ask, catch: () => new EncryptedStorageUnavailable() });

  return {
    isAvailable: Effect.orElseSucceed(
      asked(() => main.sealAvailable()),
      () => false,
    ),
    encrypt: (plainText) =>
      Effect.map(
        asked(() => main.seal(plainText)),
        (sealed) => Buffer.from(sealed, "base64"),
      ),
    decrypt: (cipherText) => asked(() => main.unseal(Buffer.from(cipherText).toString("base64"))),
  };
}

function mainLoginItems(main: PortTable<MainAnswers>): LoginItems {
  return {
    status: (serviceName) => Effect.promise(() => main.loginItemStatus(serviceName)),
    set: (serviceName, openAtLogin) =>
      Effect.promise(() => main.setLoginItem({ serviceName, openAtLogin })),
    inApplications: Effect.promise(() => main.inApplications()),
  };
}

function hostSeamLayersFor(dependencies: HostSeamDependencies) {
  const { facts, place, main, drawn } = dependencies;

  const consent = Layer.succeed(SignInConsent, {
    open: <Grant extends object>(options: LoopbackConsentOptions<Grant>) =>
      loopbackConsent({ ...options, isOnline: () => net.isOnline() }),
  });

  return Layer.mergeAll(
    Layer.succeed(StateRoot, facts.stateRoot),
    Layer.succeed(RunMode, facts.runMode),
    Layer.succeed(AppIdentity, {
      appVersion: facts.appVersion,
      packaged: facts.packaged,
      platform: PRODUCT_PLATFORM.DESKTOP,
      machine: productEventMachineOf(
        facts.platform,
        facts.translated ? DEVICE_ARCH.ARM64 : process.arch,
      ),
      deviceZone: readerZone,
    }),
    Layer.succeed(Environment, ConfigProvider.fromEnvRecord(process.env)),
    Layer.succeed(ServiceOrigin, facts.hostedServiceBaseUrl),
    Layer.succeed(IdSource, { create: () => randomUUID() }),
    Layer.succeed(ExternalOpener, { open: (url) => main.openExternal(url) }),
    Layer.succeed(PlatformLoopStalls, place.loopStalls),
    reporterLayer((message, attributes) => told(main.report({ message, attributes }))),
    Layer.effect(
      LocalDatabaseDriver,
      Effect.gen(function* () {
        const driver = yield* LocalDatabaseDriver;
        const spawn = yield* KeptStoreProcess;

        return {
          ...driver,
          collections: keptCollectionsOverProcess(spawn),
          account: accountDatabaseOverProcess(spawn, facts.accountDatabase),
        };
      }),
    ).pipe(Layer.provide(nodeSqliteDriverLayer)),
    Layer.succeed(TerminalSocket, openTerminalSocketOverWs),
    Layer.succeed(LoopbackListener, listenOnLoopbackOverNet),
    Layer.effect(
      MirrorPlatform,
      Effect.map(mirrorMatchInProcess(place.scripts(HOST_SCRIPT.MIRROR_MATCHING)), (matcher) => ({
        ...mirrorPlatform(os.homedir()),
        tracer: place.tracer,
        matcher,
      })),
    ),
    deviceConcernsLayer,
    thisMacHostLayer(
      {
        stateRoot: facts.stateRoot,
        appVersion: facts.appVersion,
        packaged: facts.packaged,
        host: facts.flavor.host,
        appName: facts.flavor.appName,
        translated: facts.translated,
      },
      mainLoginItems(main),
    ),
    Layer.provide(
      oauthAccountSourceLayer,
      Layer.merge(Layer.succeed(SecretCipher, mainCipher(main)), consent),
    ),
    Layer.succeed(GateWatch, (step) =>
      told(main.gatePassed({ step, at: performance.timeOrigin + performance.now() })),
    ),
    Layer.succeed(FirstDrawn, Deferred.await(drawn)),
  );
}

export function hostAssemblyLayerFor(
  dependencies: HostSeamDependencies,
): Layer.Layer<
  HostAssemblyTag | ServiceReach,
  DuplicateGatewayMethod | DuplicateHostAct,
  KeptStoreProcess
> {
  const seams = hostSeamLayersFor(dependencies);

  const spawning = Layer.provideMerge(
    NodeChildProcessSpawner.layer,
    Layer.mergeAll(NodeFileSystem.layer.pipe(Layer.provide(armedWatchLayer)), NodePath.layer),
  );

  return Layer.provide(
    hostAssemblyLayer(ALL_HOST_PLATFORM_CONCERNS),
    Layer.mergeAll(
      Layer.provideMerge(hostKernelLayer, seams),
      Layer.provideMerge(computerUseHelperLayer(dependencies.facts.nativeDirectory), spawning),
      FetchHttpClient.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.Fetch, hostedConnection.fetch)),
      ),
    ),
  ).pipe(Layer.provideMerge(serviceReachLayer));
}
