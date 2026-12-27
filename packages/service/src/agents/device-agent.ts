import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { DeviceDatabase } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import { failAgentBoot } from "@repo/database/models/agent-boot-store";
import { latestTurnOf, RUNNING_TURN_STATUSES, readAgent } from "@repo/database/models/agent-store";
import {
  claimDeviceAgentLine,
  deviceAgentLineStanding,
  deviceAgentLinesWaiting,
  deviceAgentPin,
  deviceAgentRequestsWaiting,
  latestDeviceAgentLaunch,
  settleDeviceAgentLine,
  withdrawExpiredDeviceAgentRows,
} from "@repo/database/models/device-agent-store";
import { beatDevice, deviceLayout } from "@repo/database/models/device-store";
import { openMacLaunchSecrets, parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  sandboxRequestsWaiting,
  withdrawExpiredSandboxRequests,
} from "@repo/database/models/sandbox-request-store";
import { turnUnstarted } from "@repo/database/models/turn-standing";
import { storeWriter } from "@repo/database/models/writer";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { BOOT_FAILURE } from "@repo/features/agent-boot";
import {
  DEVICE_AGENT_LINE_KIND,
  type DeviceAgentLaunchSecrets,
  type DeviceLaunchUnstarted,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { Clock, DateTime, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import { TURN_FAILURE, TURN_STATUS } from "../core.js";
import { HostedEnvironment } from "../environment.js";
import { heldUntil } from "../http/held-read.js";
import { bootFailureReported } from "./coder-host/boot.js";
import { reportedLostTurns } from "./coder-host/reconcile.js";
import { launchStoppedDetail } from "./coder-host/status.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";

const DEVICE_AGENT_SERVICE = {
  HOLD: Duration.seconds(20),
  POLL: Duration.millis(500),
  EXPIRY: Duration.hours(26),
} as const;

const DEVICE_EXIT_UNKNOWN = "device";

type DeviceAgentEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const decodeSecrets = Schema.decodeUnknownResult(
  Schema.fromJsonString(deviceAgentLaunchSecretsSchema),
);

export function deviceAgentDeviceOf(
  db: DeviceDatabase,
  deviceId: string,
): DeviceAgentEffect<boolean> {
  return Effect.map(deviceLayout(db, deviceId), Option.isSome);
}

function heldRead<A>(
  db: DeviceDatabase,
  waiting: DeviceAgentEffect<readonly A[]>,
): DeviceAgentEffect<readonly A[]> {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    yield* beatDevice(db);
    yield* withdrawExpiredDeviceAgentRows(
      db.userId,
      new Date(now - Duration.toMillis(DEVICE_AGENT_SERVICE.EXPIRY)),
    );
    const topics: readonly SyncTopic[] = [[TOPIC.DEVICE, db.deviceId]];

    const found = yield* heldUntil(
      waiting,
      (rows) => rows.length > 0,
      topics,
      DEVICE_AGENT_SERVICE.POLL,
      DEVICE_AGENT_SERVICE.HOLD,
    );

    return Option.match(found, { onNone: () => [], onSome: ({ read }) => read });
  });
}

export const nothingHeld: Effect.Effect<readonly never[]> = Effect.as(
  Effect.sleep(DEVICE_AGENT_SERVICE.HOLD),
  [],
);

export function deviceAgentLinesFor(db: DeviceDatabase) {
  return heldRead(db, deviceAgentLinesWaiting(db));
}

export function deviceAgentRequestsFor(db: DeviceDatabase) {
  return heldRead(db, deviceAgentRequestsWaiting(db));
}

export function deviceSandboxRequestsFor(db: DeviceDatabase) {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const before = new Date(now - Duration.toMillis(DEVICE_AGENT_SERVICE.EXPIRY));
    yield* withdrawExpiredSandboxRequests(db.userId, before);

    return yield* heldRead(db, sandboxRequestsWaiting(db));
  });
}

const openedSecrets = (userId: string, agentId: string, sealed: string) =>
  Effect.gen(function* () {
    const environment = yield* Effect.serviceOption(HostedEnvironment);
    const keys = Option.getOrUndefined(environment)?.providerKeyEncryptionKeys;
    const ring = parseKeyRing(keys);

    if (Result.isFailure(ring)) {
      yield* Effect.logWarning("a local agent's launch secrets found no key ring to open them");

      return Option.none<DeviceAgentLaunchSecrets>();
    }

    const opened = openMacLaunchSecrets(ring.success, { userId, agentId }, sealed);

    const read = Result.isSuccess(opened)
      ? decodeSecrets(Redacted.value(opened.success))
      : undefined;

    if (read === undefined || Result.isFailure(read)) {
      yield* Effect.logWarning("a local agent's launch secrets did not open");

      return Option.none<DeviceAgentLaunchSecrets>();
    }

    return Option.some(read.success);
  });

export function claimedDeviceAgentLine(db: DeviceDatabase, id: string, claimToken?: string) {
  return Effect.gen(function* () {
    const claimed = yield* claimDeviceAgentLine(db, id, claimToken);

    if (Option.isNone(claimed)) return Option.none();
    const { sealedSecrets, secretsGone, ...line } = claimed.value;

    if (secretsGone) return Option.some({ line, secretsGone: true as const });

    if (line.kind !== DEVICE_AGENT_LINE_KIND.LAUNCH || sealedSecrets === null) {
      return Option.some({ line });
    }

    if (Option.isNone(yield* deviceAgentPin(line.agentId))) return Option.some({ line });
    const secrets = yield* openedSecrets(db.userId, line.agentId, sealedSecrets);

    return Option.some(Option.isSome(secrets) ? { line, secrets: secrets.value } : { line });
  });
}

export function settledDeviceAgentLine(
  db: DeviceDatabase,
  id: string,
  exitCode?: number,
  unstarted?: DeviceLaunchUnstarted,
) {
  const { userId, deviceId } = db;

  return Effect.gen(function* () {
    const fresh = yield* settleDeviceAgentLine(db, id, exitCode);

    const settled = Option.isSome(fresh)
      ? fresh
      : Option.filter(
          yield* deviceAgentLineStanding(userId, id),
          (standing) => standing.settled && standing.deviceId === deviceId,
        );

    if (Option.isNone(settled)) return false;
    const { agentId, kind } = settled.value;

    if (kind !== DEVICE_AGENT_LINE_KIND.LAUNCH) return true;

    if (Option.isNone(yield* deviceAgentPin(agentId))) return true;
    const newest = yield* latestDeviceAgentLaunch(userId, agentId);

    if (Option.isNone(newest) || newest.value.id !== id) return true;
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return true;
    const { conversationId } = agent.value;
    const turn = yield* latestTurnOf(userId, conversationId);

    const held =
      turn !== undefined &&
      (turn.waitsUntil != null || turn.waitsOnDevice === true) &&
      turn.cancelRequestedAt === null &&
      RUNNING_TURN_STATUSES.has(turn.status);

    const awaitsNextLaunch =
      newest.value.stopped &&
      turn?.status === TURN_STATUS.QUEUED &&
      turn.cancelRequestedAt === null;

    if (held || awaitsNextLaunch) return true;
    const now = yield* DateTime.nowAsDate;
    const bootFailed = yield* failAgentBoot(agentId, BOOT_FAILURE.MAC_UNSTARTED, now);

    const turnReports =
      turn !== undefined &&
      turn.cancelRequestedAt === null &&
      RUNNING_TURN_STATUSES.has(turn.status);

    if (Option.isSome(bootFailed) && !turnReports) {
      yield* bootFailureReported(agent.value, {
        attempt: bootFailed.value.attempt,
        failure: BOOT_FAILURE.MAC_UNSTARTED,
      });
    }

    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const unopened = !newest.value.stopped && turn !== undefined && turnUnstarted(turn);
    const detail = unopened ? launchStoppedDetail(newest.value.step, unstarted) : undefined;
    const failure = unopened ? TURN_FAILURE.MODEL : TURN_FAILURE.RUNNER_LOST;

    const failed = yield* settleRunnerLostTurns(
      writer,
      agent.value.conversationId,
      yield* Clock.currentTimeMillis,
      detail,
      undefined,
      failure,
    );

    if (failure === TURN_FAILURE.RUNNER_LOST) {
      yield* reportedLostTurns(
        agent.value,
        failed.map((id) => ({ id, failure })),
        exitCode === undefined ? DEVICE_EXIT_UNKNOWN : String(exitCode),
      );
    }

    return true;
  });
}
