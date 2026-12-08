import { randomUUID } from "node:crypto";
import os from "node:os";
import { HostedDeviceAgentClient } from "@repo/features";
import { DEVICE_CAPABILITY, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Clock, Effect, Layer, Option, type Scope, SubscriptionRef } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { composeLocalAgents } from "../compose-local-agents.js";
import { composeSandboxRequests } from "../compose-sandbox-requests.js";
import { LocalAgentPlatform, type LocalAgentPlatformSeam, Reporter } from "../effect/seams.js";
import { type HostDevice, hostDeviceWhen, markHostDeviceRefused } from "../host-device-record.js";
import { hostKeepAwake } from "./host-keep-awake.js";
import { hostRunnersLeftStopped } from "./host-runners-left.js";
import { hostServiceStanding } from "./host-standing.js";
import { type HostReleases, hostTargetOf, hostUpdate } from "./host-update.js";
import type { HostVmsProbe, HostVmsServices } from "./host-vms.js";

const MIB = 1024 * 1024;

export const HOST_DAEMON_END = { REMOVED: "removed", UPDATED: "updated" } as const;

export interface HostDaemonOptions {
  readonly stateRoot: string;
  readonly device: HostDevice;
  readonly version: string;
  readonly platform: LocalAgentPlatformSeam;
  readonly releases?: HostReleases | undefined;
  readonly pid: number;
  readonly vms: Effect.Effect<HostVmsProbe, never, Scope.Scope | HostVmsServices>;
}

function vmsReported(platform: LocalAgentPlatformSeam, vms: HostVmsProbe): LocalAgentPlatformSeam {
  return "socket" in vms
    ? {
        ...platform,
        deviceCapabilities: [...platform.deviceCapabilities, DEVICE_CAPABILITY.RUNS_VMS],
      }
    : { ...platform, deviceVmsUnavailable: vms.unavailable };
}

export const hostDaemon = Effect.fnUntraced(function* (options: HostDaemonOptions) {
  const { report } = yield* Reporter;

  const standing = yield* hostServiceStanding({
    serviceOrigin: options.device.serviceOrigin,
    version: options.version,
    report,
  });

  const secret = `Bearer ${options.device.deviceSecret}`;
  const { deviceId } = options.device;
  const { releases, platform } = options;
  const target = hostTargetOf(platform.devicePlatform, platform.deviceArch);
  const now = yield* Clock.currentTimeMillis;
  yield* hostRunnersLeftStopped(options.stateRoot, now - os.uptime() * 1000);

  const ended = yield* Effect.scoped(
    Effect.gen(function* () {
      const update =
        releases === undefined || target === undefined
          ? undefined
          : yield* hostUpdate({ releases, version: options.version, target });

      const working = yield* SubscriptionRef.make(false);
      const vms = yield* options.vms;
      const probed = vmsReported(platform, vms);

      const client = new HostedDeviceAgentClient({
        serviceBaseUrl: options.device.serviceOrigin,
        credential: { authorization: () => Effect.succeed(secret) },
      });

      if ("socket" in vms) {
        const sandboxes = yield* composeSandboxRequests({
          deviceId,
          client,
          socket: vms.socket,
          arch: platform.deviceArch,
          capacity: { cores: os.cpus().length, memoryMb: Math.floor(os.totalmem() / MIB) },
          switchedOn: standing.asking,
        }).pipe(Effect.updateService(HttpClient.HttpClient, standing.client));

        yield* Effect.forkScoped(sandboxes.lifetime);
      }

      if (platform.devicePlatform === DEVICE_PLATFORM.DARWIN) {
        yield* Effect.forkScoped(
          hostKeepAwake({
            stateRoot: options.stateRoot,
            working: SubscriptionRef.changes(working),
            pid: options.pid,
          }),
        );
      }

      const composer = yield* composeLocalAgents({
        kernel: { stateRoot: options.stateRoot, createId: randomUUID },
        deviceId,
        switchedOn: standing.asking,
        client,
        update: update?.follower,
        working,
      }).pipe(
        Effect.provide(Layer.succeed(LocalAgentPlatform, probed)),
        Effect.updateService(HttpClient.HttpClient, standing.client),
      );

      return yield* Effect.andThen(
        composer.lifetime,
        Effect.race(
          Effect.as(standing.secretRefused, HOST_DAEMON_END.REMOVED),
          Effect.as(update?.ended ?? Effect.never, HOST_DAEMON_END.UPDATED),
        ),
      );
    }),
  );

  if (ended === HOST_DAEMON_END.REMOVED) {
    yield* Effect.ignore(markHostDeviceRefused(options.stateRoot, options.device.deviceSecret));
  }

  return ended;
});

export interface HostRefusedRestOptions {
  readonly stateRoot: string;
  readonly device: HostDevice;
}

export const hostRefusedRest = Effect.fnUntraced(function* (options: HostRefusedRestOptions) {
  const { report } = yield* Reporter;
  const { stateRoot, device } = options;
  report(
    `${PRODUCT_NAME} host: ${PRODUCT_NAME} refused this box's secret, so it was removed. Connect it again to follow its agents.`,
  );
  yield* hostDeviceWhen(
    stateRoot,
    (kept) =>
      !Option.exists(
        kept,
        (record) => record.refused === true && record.deviceSecret === device.deviceSecret,
      ),
  );
});
