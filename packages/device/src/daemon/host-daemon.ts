import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { HostedDeviceAgentClient } from "@repo/features";
import { DEVICE_CAPABILITY, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  type HostDevice,
  hostDeviceWhen,
  markHostDeviceRefused,
  readHostDevice,
} from "@repo/host/host-device-record";
import { LocalAgentPlatform, type LocalAgentPlatformSeam, Reporter } from "@repo/host/seams";
import { Clock, Effect, Layer, Option, type Scope, Stream, SubscriptionRef } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { composeLocalAgents } from "../compose-local-agents.js";
import { composeSandboxRequests } from "../compose-sandbox-requests.js";
import { agentImages } from "./agent-image.js";
import { hostKeepAwake } from "./host-keep-awake.js";
import { hostRunnersLeftStopped } from "./host-runners-left.js";
import { hostServiceStanding } from "./host-standing.js";
import { type HostReleases, hostTargetOf, hostUpdate } from "./host-update.js";
import { HOST_VM_REPORT } from "./host-vm-report.js";
import { type HostVms, type HostVmsServices, hostVmsDeleted, hostVmsWorking } from "./host-vms.js";

const MIB = 1024 * 1024;

export const HOST_DAEMON_END = {
  REMOVED: "removed",
  UPDATED: "updated",
} as const;

export interface HostDaemonOptions {
  readonly stateRoot: string;
  readonly device: HostDevice;
  readonly version: string;
  readonly platform: LocalAgentPlatformSeam;
  readonly releases?: HostReleases | undefined;
  readonly pid: number;
  readonly vms: Effect.Effect<HostVms, never, Scope.Scope | HostVmsServices>;
}

function vmsReported(platform: LocalAgentPlatformSeam, vms: HostVms): LocalAgentPlatformSeam {
  return "socket" in vms
    ? {
        ...platform,
        deviceCapabilities: [
          ...platform.deviceCapabilities,
          DEVICE_CAPABILITY.RUNS_VMS,
          DEVICE_CAPABILITY.VM_SEEDS,
        ],
      }
    : { ...platform, deviceVmsUnavailable: vms.unavailable };
}

const stillEnrolledAs = (stateRoot: string, deviceSecret: string) =>
  Effect.map(readHostDevice(stateRoot), (kept) =>
    Option.exists(kept, (record) => record.deviceSecret === deviceSecret),
  );

const removedVmsDeleted = (stateRoot: string, deviceSecret: string) =>
  Effect.flatMap(Reporter, ({ report }) =>
    stillEnrolledAs(stateRoot, deviceSecret).pipe(
      Effect.flatMap((enrolled) => (enrolled ? hostVmsDeleted(stateRoot) : Effect.void)),
      Effect.catch((failure) =>
        Effect.sync(() =>
          report(`${PRODUCT_NAME} host: its VMs were not all deleted as it was removed.`, {
            reason: String(failure),
          }),
        ),
      ),
    ),
  );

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

      const images =
        "socket" in vms
          ? yield* agentImages({ folder: vms.images, arch: platform.deviceArch })
          : undefined;

      if ("socket" in vms && images !== undefined) {
        const sandboxes = yield* composeSandboxRequests({
          deviceId,
          client,
          socket: vms.socket,
          decider: vms.decider,
          seeds: vms.seeds,
          image: images.image,
          arch: platform.deviceArch,
          capacity: { cpus: os.availableParallelism(), memoryMib: Math.floor(os.totalmem() / MIB) },
          serve: vms.serve,
          switchedOn: standing.asking,
          reporting: {
            client,
            unknownFile: path.join(options.stateRoot, HOST_VM_REPORT.UNKNOWN_FILE),
          },
        }).pipe(Effect.updateService(HttpClient.HttpClient, standing.client));

        yield* Effect.forkScoped(sandboxes.lifetime);
      }

      if (platform.devicePlatform === DEVICE_PLATFORM.DARWIN) {
        yield* Effect.forkScoped(
          hostKeepAwake({
            stateRoot: options.stateRoot,
            working: Stream.zipLatestWith(
              SubscriptionRef.changes(working),
              "socket" in vms ? hostVmsWorking(vms.socket) : Stream.succeed(false),
              (folders, vmsRunning) => folders || vmsRunning,
            ),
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
        imagePinned: images?.prewarm,
        working,
      }).pipe(
        Effect.provide(Layer.succeed(LocalAgentPlatform, probed)),
        Effect.updateService(HttpClient.HttpClient, standing.client),
      );

      const end = yield* Effect.andThen(
        composer.lifetime,
        Effect.raceAll([
          Effect.as(standing.secretRefused, HOST_DAEMON_END.REMOVED),
          Effect.as(update?.ended ?? Effect.never, HOST_DAEMON_END.UPDATED),
        ]),
      );

      if (end === HOST_DAEMON_END.REMOVED) {
        yield* removedVmsDeleted(options.stateRoot, options.device.deviceSecret);
      }

      return end;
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
  report(`${PRODUCT_NAME} host: this box was removed. Connect it again to follow its agents.`);
  yield* hostDeviceWhen(
    stateRoot,
    (kept) =>
      !Option.exists(
        kept,
        (record) => record.refused === true && record.deviceSecret === device.deviceSecret,
      ),
  );
});
