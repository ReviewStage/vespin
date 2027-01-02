import { isIP } from "node:net";
import type { DeviceDatabase } from "@repo/database/core/scoped-db";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import { readAgent } from "@repo/database/models/agent-store";
import {
  answerDeviceAgentRequest,
  claimDeviceAgentRequest,
  openDeviceAgentLaunches,
  stepDeviceAgentLaunch,
} from "@repo/database/models/device-agent-store";
import { beatDevice, machineColumns } from "@repo/database/models/device-store";
import {
  HOST_PAIRING,
  type HostPairingOpening,
  openHostPairing,
  pollHostPairing,
} from "@repo/database/models/host-pairing-store";
import { hostSandboxesWantedOn } from "@repo/database/models/host-sandboxes";
import { enrollOwnDevice, hostsOf, registerHost } from "@repo/database/models/host-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  answerSandboxRequest,
  claimSandboxRequest,
} from "@repo/database/models/sandbox-request-store";
import { storeWriter } from "@repo/database/models/writer";
import { HOST_SANDBOX_STATE, type HostSandboxState } from "@repo/database/schemas/host-sandbox";
import { hostedOperations } from "@repo/features/contract";
import {
  DEVICE_AGENT_BOUNDS,
  DEVICE_LAUNCH_STEP,
  type DeviceAgentRelease,
  type DeviceLaunchStep,
  type DevicePlatform,
} from "@repo/features/device-agent-wire";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { HOST_RELEASE } from "@repo/features/host-release";
import {
  HOST_PAIRING_POLL_STATUS,
  HOST_WIRE,
  hostConnectPath,
  hostVersionMeets,
  type OwnDeviceEnrollRequest,
  shownHostUserCode,
} from "@repo/features/host-wire";
import { cleanMachineName } from "@repo/features/machine-name";
import { SANDBOX_VM_WANTED } from "@repo/features/sandbox-request-wire";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { Duration, Effect, Option, Result } from "effect";
import {
  admittedHostVersion,
  hostSecretHash,
  mintHostSecret,
  mintHostUserCode,
  presentedHostVersion,
} from "../auth/device-secret.js";
import { HostedEnvironment } from "../environment.js";
import { recordServerEvent, SERVER_EVENT, SERVER_HOST_KIND } from "../events/server-events.js";
import { afterResponse } from "../http/after-response.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { createRateBrake } from "../http/rate-brake.js";
import { RATE_LIMIT_SCOPE } from "../observability/rejections.js";
import {
  bearerOnlyMiddleware,
  deviceMiddleware,
  hostedPart,
  pairingHostMiddleware,
  pollSecretMiddleware,
} from "../orpc/base.js";
import { handle, handleDevice, handlePairing, handlePolling } from "../orpc/handle.js";
import { queueAtTouch } from "./coder-host/agent-queue.js";
import { bootBecameReady } from "./coder-host/boot.js";
import { hostWriteCarriedOn } from "./coder-host/carry-on.js";
import { routedSessions } from "./coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import {
  claimedDeviceAgentLine,
  deviceAgentDeviceOf,
  deviceAgentLinesFor,
  deviceAgentRequestsFor,
  deviceSandboxRequestsFor,
  settledDeviceAgentLine,
} from "./device-agent.js";
import { macSeedWarmed, pinnedImage } from "./host-workspace-seed.js";
import { removeAccountHost } from "./hosts-procedures.js";
import { settleLostHostTurns } from "./lost-host-turns.js";

export interface DeviceAgentsProcedureSeams {
  resolveUserId: UserIdResolver;
}

const DONE = { done: true } as const;

const ADDRESS_HEADER = {
  REAL_IP: "x-real-ip",
  FORWARDED_FOR: "x-forwarded-for",
} as const;

const UNNAMED_ADDRESS = "unnamed";

const PAIRING_START_BRAKE = {
  scope: RATE_LIMIT_SCOPE.DEVICE_PAIRING,
  windowMs: 10 * 60 * 1_000,
  maxRequestsPerWindow: 10,
  maxTrackedUsers: 10_000,
};

function requestAddressOf(request: Request): string | undefined {
  const named =
    request.headers.get(ADDRESS_HEADER.REAL_IP) ??
    request.headers.get(ADDRESS_HEADER.FORWARDED_FOR)?.split(",")[0];

  const address = named?.trim() ?? "";

  return isIP(address) === 0 ? undefined : address;
}

function connectUrlOf(request: Request, userCode: string): string {
  return new URL(hostConnectPath(userCode), new URL(request.url).origin).href;
}

const openedPairing = (opening: Omit<HostPairingOpening, "userCode">) =>
  Effect.gen(function* () {
    const userCode = mintHostUserCode();
    const opened = yield* hostedStoreOrUnavailable(openHostPairing({ ...opening, userCode }));

    if (Option.isSome(opened)) return userCode;
    yield* Effect.logError("the pairing code minted was already shown");

    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  });

const ownDevice = (db: DeviceDatabase, deviceId: string) =>
  deviceId === db.deviceId ? Effect.void : Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

const followed = (db: DeviceDatabase, deviceId: string) =>
  Effect.gen(function* () {
    if (!(yield* hostedStoreOrUnavailable(deviceAgentDeviceOf(db, deviceId)))) {
      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }
  });

const STEP_PICKUP_MS: Partial<Record<DeviceLaunchStep, number>> = {
  [DEVICE_LAUNCH_STEP.FETCHING]: DEVICE_AGENT_BOUNDS.WORKTREE_MS + TURN_DEADLINE.PICKUP_MS,
  [DEVICE_LAUNCH_STEP.STARTING]: TURN_DEADLINE.PICKUP_MS,
};

const pickupPushed = (userId: string, agentId: string, step: DeviceLaunchStep) =>
  Effect.gen(function* () {
    const within = STEP_PICKUP_MS[step];

    if (within === undefined) return;
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return;
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.pushQueuedPickup({ userId, conversationId: agent.value.conversationId }, within);
  });

const macRunnerStarted = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);
    const boot = yield* agentBootOf(agentId);

    if (Option.isNone(agent) || Option.isNone(boot)) return;
    yield* bootBecameReady(agent.value, boot.value.attempt);
  });

const keptMachineName = (name: string) =>
  Effect.gen(function* () {
    const kept = cleanMachineName(name);

    if (kept === "") return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

    return kept;
  });

const joinedMachineName = (name: string, platform: DevicePlatform): string => {
  const kept = cleanMachineName(name);

  return kept === "" ? DEVICE_PLATFORM_NAME[platform] : kept;
};

const enrollingMachine = ({ name, platform, arch }: OwnDeviceEnrollRequest) => {
  if (name !== undefined && platform !== undefined && arch !== undefined) {
    return Effect.succeed({ name: joinedMachineName(name, platform), platform, arch });
  }

  return name === undefined && platform === undefined && arch === undefined
    ? Effect.succeed(undefined)
    : Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
};

const sandboxKeyRing = Effect.gen(function* () {
  const environment = yield* Effect.serviceOption(HostedEnvironment);
  const keys = Option.getOrUndefined(environment)?.providerKeyEncryptionKeys;
  const ring = parseKeyRing(keys);

  if (Result.isFailure(ring)) {
    yield* Effect.logError("the deployment has no key ring for sandbox requests");

    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  return ring.success;
});

const sandboxSpan = (request: { readonly kind: string; readonly sandboxName: string }) =>
  Effect.annotateCurrentSpan({
    sandboxRequestKind: request.kind,
    sandboxName: request.sandboxName,
  });

const WANTED_OF_ROW = {
  [HOST_SANDBOX_STATE.CREATING]: SANDBOX_VM_WANTED.RUNNING,
  [HOST_SANDBOX_STATE.RUNNING]: SANDBOX_VM_WANTED.RUNNING,
  [HOST_SANDBOX_STATE.STOPPED]: SANDBOX_VM_WANTED.STOPPED,
  [HOST_SANDBOX_STATE.DELETED]: SANDBOX_VM_WANTED.DELETED,
} as const satisfies Record<HostSandboxState, string>;

const keptOrNotFound = (kept: boolean) =>
  kept ? Effect.succeed(DONE) : Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

const hostWrite = <A, E, R, S = never>(
  { userId, deviceId }: DeviceDatabase,
  write: Effect.Effect<A, E, R>,
  returned?: Effect.Effect<void, never, S>,
) =>
  hostWriteCarriedOn(
    routedSessions,
    userId,
    deviceId,
    (agent) => queueAtTouch(routedSessions, agent),
    write,
    returned,
  );

function newerReleaseFor(request: Request): DeviceAgentRelease | undefined {
  const version = presentedHostVersion(request);

  if (version === undefined) return undefined;

  if (hostVersionMeets(version, HOST_RELEASE.VERSION)) return undefined;

  return { version: HOST_RELEASE.VERSION, sha256: HOST_RELEASE.SHA256 };
}

export function deviceAgentsProcedures(seams: DeviceAgentsProcedureSeams) {
  const deviceAgents = hostedPart.use(deviceMiddleware());
  const signedIn = hostedPart.use(bearerOnlyMiddleware(seams.resolveUserId));
  const pairing = hostedPart.use(pairingHostMiddleware);
  const polling = hostedPart.use(pollSecretMiddleware);
  const startBrake = createRateBrake(PAIRING_START_BRAKE);

  return {
    ...pairing.router({
      startPairing: handlePairing(
        hostedOperations["deviceAgents.startPairing"],
        function* ({ input, request, hostVersion }) {
          const ip = requestAddressOf(request);

          if (!(yield* startBrake.check(ip ?? UNNAMED_ADDRESS))) {
            return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
          }

          const poll = mintHostSecret(HOST_WIRE.POLL_SECRET_PREFIX);
          const { platform, arch } = input;
          const name = yield* keptMachineName(input.name);

          const userCode = yield* openedPairing({
            pollSecretHash: poll.hash,
            name,
            platform,
            arch,
            version: hostVersion,
            ip: ip ?? null,
          });

          return {
            pollSecret: poll.secret,
            userCode: shownHostUserCode(userCode),
            url: connectUrlOf(request, userCode),
            expiresInMs: Duration.toMillis(HOST_PAIRING.LIFETIME),
            intervalMs: Duration.toMillis(HOST_PAIRING.POLL_INTERVAL),
          };
        },
      ),
    }),
    ...polling.router({
      pollPairing: handlePolling(
        hostedOperations["deviceAgents.pollPairing"],
        function* ({ pollSecret }) {
          const minted = mintHostSecret(HOST_WIRE.DEVICE_SECRET_PREFIX);

          const polled = yield* hostedStoreOrUnavailable(
            pollHostPairing(hostSecretHash(pollSecret), minted.hash),
          );

          if (polled.status !== HOST_PAIRING_POLL_STATUS.APPROVED) return { status: polled.status };
          yield* recordServerEvent(
            SERVER_EVENT.HOST_INSTALL,
            { userId: polled.userId },
            {
              kind: SERVER_HOST_KIND.BOX_HOST,
            },
          );

          return { status: polled.status, deviceId: polled.deviceId, deviceSecret: minted.secret };
        },
      ),
    }),
    ...signedIn.router({
      enrollOwn: handle(
        hostedOperations["deviceAgents.enrollOwn"],
        function* ({ input, db, userId, request }) {
          const version = yield* admittedHostVersion(presentedHostVersion(request));
          const minted = mintHostSecret(HOST_WIRE.DEVICE_SECRET_PREFIX);
          const machine = yield* enrollingMachine(input);
          const before = yield* hostedStoreOrUnavailable(hostsOf(db));

          const enrolled = yield* hostedStoreOrUnavailable(
            enrollOwnDevice(db, {
              id: input.deviceId,
              version,
              secretHash: minted.hash,
              ...machineColumns(input),
              ...(machine === undefined ? undefined : { machine }),
            }),
          );

          if (Option.isNone(enrolled)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
          yield* settleLostHostTurns(enrolled.value);

          if (!before.some((host) => host.id === input.deviceId)) {
            yield* recordServerEvent(
              SERVER_EVENT.HOST_INSTALL,
              { userId },
              {
                kind: SERVER_HOST_KIND.THIS_MAC,
              },
            );
          }

          return { deviceId: input.deviceId, deviceSecret: minted.secret };
        },
      ),
    }),
    ...deviceAgents.router({
      leave: handleDevice(hostedOperations["deviceAgents.leave"], function* ({ input, db }) {
        yield* ownDevice(db, input.deviceId);
        yield* removeAccountHost(db, input.deviceId);

        return DONE;
      }),
      register: handleDevice(
        hostedOperations["deviceAgents.register"],
        function* ({ input, db, userId }) {
          yield* ownDevice(db, input.deviceId);
          const { deviceId, ...device } = input;
          const name = joinedMachineName(device.name, device.platform);

          const registered = yield* hostedStoreOrUnavailable(
            hostWrite(db, registerHost(db, { id: deviceId, ...device, name })),
          );

          if (Option.isNone(registered)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
          yield* settleLostHostTurns(registered.value);

          yield* macSeedWarmed(userId, deviceId);

          return DONE;
        },
      ),
      beat: handleDevice(hostedOperations["deviceAgents.beat"], function* ({ input, db, request }) {
        yield* followed(db, input.deviceId);
        const { update, updateFailure } = input;

        const beaten = yield* hostedStoreOrUnavailable(
          hostWrite(
            db,
            beatDevice(db, { update, updateFailure }),
            macSeedWarmed(db.userId, db.deviceId),
          ),
        );

        if (Option.isNone(beaten)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        const openLaunches = yield* hostedStoreOrUnavailable(openDeviceAgentLaunches(db));

        const release = newerReleaseFor(request);

        const image = beaten.value.takesVmAgents ? yield* pinnedImage : Option.none<string>();

        return {
          ...DONE,
          openLaunches,
          ...(release === undefined ? undefined : { release }),
          ...(Option.isNone(image) ? undefined : { image: image.value }),
        };
      }),
      lines: handleDevice(hostedOperations["deviceAgents.lines"], function* ({ input, db }) {
        yield* followed(db, input.deviceId);

        const lines = yield* hostedStoreOrUnavailable(deviceAgentLinesFor(db));

        return { lines };
      }),
      claimLine: handleDevice(
        hostedOperations["deviceAgents.claimLine"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);

          const claimed = yield* hostedStoreOrUnavailable(
            claimedDeviceAgentLine(db, input.id, input.claimToken),
          );

          if (Option.isNone(claimed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

          return claimed.value;
        },
      ),
      lineStep: handleDevice(
        hostedOperations["deviceAgents.lineStep"],
        function* ({ input, db, userId }) {
          yield* Effect.annotateCurrentSpan("launchStep", input.step);
          yield* followed(db, input.deviceId);

          const stepped = yield* hostedStoreOrUnavailable(
            stepDeviceAgentLaunch(db, input.id, input.step),
          );

          if (Option.isSome(stepped) && stepped.value.advanced) {
            yield* hostedStoreOrUnavailable(
              pickupPushed(userId, stepped.value.agentId, input.step),
            );
          }

          if (Option.isSome(stepped) && input.step === DEVICE_LAUNCH_STEP.STARTING) {
            yield* afterResponse(
              "a Mac's first launch up",
              macRunnerStarted(userId, stepped.value.agentId),
            );
          }

          return yield* keptOrNotFound(Option.isSome(stepped));
        },
      ),
      settleLine: handleDevice(
        hostedOperations["deviceAgents.settleLine"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);

          return yield* keptOrNotFound(
            yield* hostedStoreOrUnavailable(
              settledDeviceAgentLine(db, input.id, input.exitCode, input.unstarted),
            ),
          );
        },
      ),
      requests: handleDevice(hostedOperations["deviceAgents.requests"], function* ({ input, db }) {
        yield* followed(db, input.deviceId);

        const requests = yield* hostedStoreOrUnavailable(deviceAgentRequestsFor(db));

        return { requests };
      }),
      claimRequest: handleDevice(
        hostedOperations["deviceAgents.claimRequest"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);

          const claimed = yield* hostedStoreOrUnavailable(claimDeviceAgentRequest(db, input.id));

          if (Option.isNone(claimed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

          return { request: claimed.value };
        },
      ),
      answerRequest: handleDevice(
        hostedOperations["deviceAgents.answerRequest"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);

          return yield* keptOrNotFound(
            yield* hostedStoreOrUnavailable(answerDeviceAgentRequest(db, input.id, input.answer)),
          );
        },
      ),
      sandboxRequests: handleDevice(
        hostedOperations["deviceAgents.sandboxRequests"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);

          const requests = yield* hostedStoreOrUnavailable(deviceSandboxRequestsFor(db));

          return { requests };
        },
      ),
      claimSandboxRequest: handleDevice(
        hostedOperations["deviceAgents.claimSandboxRequest"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);
          const ring = yield* sandboxKeyRing;

          const claimed = yield* hostedStoreOrUnavailable(claimSandboxRequest(ring, db, input.id));

          if (Option.isNone(claimed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
          yield* sandboxSpan(claimed.value);

          return { request: claimed.value };
        },
      ),
      answerSandboxRequest: handleDevice(
        hostedOperations["deviceAgents.answerSandboxRequest"],
        function* ({ input, db }) {
          yield* Effect.annotateCurrentSpan("sandboxOutcome", input.outcome.outcome);
          yield* followed(db, input.deviceId);
          const ring = yield* sandboxKeyRing;

          const answered = yield* hostedStoreOrUnavailable(
            answerSandboxRequest(ring, db, input.id, input.outcome),
          );

          if (Option.isSome(answered)) yield* sandboxSpan(answered.value);

          return yield* keptOrNotFound(Option.isSome(answered));
        },
      ),
      reportSandboxes: handleDevice(
        hostedOperations["deviceAgents.reportSandboxes"],
        function* ({ input, db }) {
          yield* followed(db, input.deviceId);

          const rows = yield* hostSandboxesWantedOn(
            db,
            input.vms.map((vm) => vm.name),
          ).pipe(hostedStoreOrUnavailable);

          return {
            wanted: rows.map((row) => ({ name: row.name, state: WANTED_OF_ROW[row.desiredState] })),
          };
        },
      ),
    }),
  };
}
