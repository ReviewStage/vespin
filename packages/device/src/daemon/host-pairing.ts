import {
  HOST_PAIRING_FAILURE,
  type HostPairingFailed,
  type HostPairingOutcome,
  pollHostPairing,
  startHostPairing,
} from "@repo/features";
import type { DeviceArch, DeviceMachine, DevicePlatform } from "@repo/features/device-agent-wire";
import {
  HOST_PAIRING_POLL_STATUS,
  HOST_WIRE,
  type HostPairingPollAnswer,
  type HostPairingStartAnswer,
} from "@repo/features/host-wire";
import { readHostDevice, writeHostDevice } from "@repo/host/host-device-record";
import { Duration, Effect, Option, Ref, Schedule } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";

const SLOW_DOWN_STEP = Duration.seconds(5);

const COLLECT_GRACE = Duration.minutes(1);

export const HOST_CONNECT_OUTCOME = {
  CONNECTED: "connected",
  ALREADY_CONNECTED: "already-connected",
  CONNECTED_ELSEWHERE: "connected-elsewhere",
  DENIED: "denied",
  EXPIRED: "expired",
  BRAKED: "braked",
  UPGRADE_NEEDED: "upgrade-needed",
  REFUSED: "refused",
  UNANSWERED: "unanswered",
} as const;

type HostConnectOutcome =
  | { readonly outcome: typeof HOST_CONNECT_OUTCOME.CONNECTED; readonly deviceId: string }
  | {
      readonly outcome:
        | typeof HOST_CONNECT_OUTCOME.ALREADY_CONNECTED
        | typeof HOST_CONNECT_OUTCOME.CONNECTED_ELSEWHERE;
      readonly serviceOrigin: string;
    }
  | {
      readonly outcome: typeof HOST_CONNECT_OUTCOME.UPGRADE_NEEDED;
      readonly minimumVersion?: string | undefined;
    }
  | {
      readonly outcome:
        | typeof HOST_CONNECT_OUTCOME.DENIED
        | typeof HOST_CONNECT_OUTCOME.EXPIRED
        | typeof HOST_CONNECT_OUTCOME.BRAKED
        | typeof HOST_CONNECT_OUTCOME.REFUSED
        | typeof HOST_CONNECT_OUTCOME.UNANSWERED;
    };

export type HostPairingCode = Omit<HostPairingStartAnswer, "pollSecret">;

export interface HostConnectInput {
  readonly stateRoot: string;
  readonly serviceOrigin: string;
  readonly name: string;
  readonly platform: DevicePlatform;
  readonly arch: DeviceArch;
  readonly machine: DeviceMachine;
  readonly version: string;
  readonly shown: (code: HostPairingCode) => Effect.Effect<void>;
}

function endedBy(failed: HostPairingFailed): HostConnectOutcome {
  return failed.failure === HOST_PAIRING_FAILURE.UPGRADE_NEEDED
    ? { outcome: HOST_CONNECT_OUTCOME.UPGRADE_NEEDED, minimumVersion: failed.minimumVersion }
    : { outcome: failed.failure };
}

function waiting(polled: HostPairingOutcome<HostPairingPollAnswer>): boolean {
  if ("failure" in polled) {
    return (
      polled.failure === HOST_PAIRING_FAILURE.BRAKED ||
      polled.failure === HOST_PAIRING_FAILURE.UNANSWERED
    );
  }

  return (
    polled.status === HOST_PAIRING_POLL_STATUS.PENDING ||
    polled.status === HOST_PAIRING_POLL_STATUS.SLOW_DOWN
  );
}

function slowedDown(polled: HostPairingOutcome<HostPairingPollAnswer>): boolean {
  return "failure" in polled
    ? polled.failure === HOST_PAIRING_FAILURE.BRAKED
    : polled.status === HOST_PAIRING_POLL_STATUS.SLOW_DOWN;
}

const settledPoll = (serviceOrigin: string, started: HostPairingStartAnswer) =>
  Effect.gen(function* () {
    const interval = yield* Ref.make(Duration.millis(started.intervalMs));

    const polled = pollHostPairing(serviceOrigin, started.pollSecret).pipe(
      Effect.tap((answer) =>
        slowedDown(answer) ? Ref.update(interval, Duration.sum(SLOW_DOWN_STEP)) : Effect.void,
      ),
    );

    const schedule = Schedule.spaced(Duration.millis(started.intervalMs)).pipe(
      Schedule.modifyDelay(() => Ref.get(interval)),
    );

    return yield* polled.pipe(
      Effect.repeat({ schedule, until: (answer) => !waiting(answer) }),
      Effect.delay(Duration.millis(started.intervalMs)),
      Effect.timeoutOption(Duration.sum(Duration.millis(started.expiresInMs), COLLECT_GRACE)),
    );
  });

function serviceOf(origin: string): string {
  return URL.canParse(origin) ? new URL(origin).href.replace(/\/+$/u, "") : origin;
}

function sameService(kept: string, asked: string): boolean {
  return serviceOf(kept) === serviceOf(asked);
}

const connected = Effect.fnUntraced(function* (input: HostConnectInput) {
  const kept = yield* readHostDevice(input.stateRoot);

  if (Option.isSome(kept) && kept.value.refused !== true) {
    return {
      outcome: sameService(kept.value.serviceOrigin, input.serviceOrigin)
        ? HOST_CONNECT_OUTCOME.ALREADY_CONNECTED
        : HOST_CONNECT_OUTCOME.CONNECTED_ELSEWHERE,
      serviceOrigin: kept.value.serviceOrigin,
    } satisfies HostConnectOutcome;
  }

  const started = yield* startHostPairing(input.serviceOrigin, {
    name: input.name,
    platform: input.platform,
    arch: input.arch,
    ...input.machine,
  });

  if ("failure" in started) return endedBy(started);
  const { userCode, url, expiresInMs, intervalMs } = started;
  yield* input.shown({ userCode, url, expiresInMs, intervalMs });
  const settled = yield* settledPoll(input.serviceOrigin, started);

  if (Option.isNone(settled)) return { outcome: HOST_CONNECT_OUTCOME.EXPIRED } as const;
  const answer = settled.value;

  if ("failure" in answer) return endedBy(answer);

  switch (answer.status) {
    case HOST_PAIRING_POLL_STATUS.APPROVED:
      yield* writeHostDevice(input.stateRoot, {
        deviceId: answer.deviceId,
        deviceSecret: answer.deviceSecret,
        serviceOrigin: input.serviceOrigin,
      }).pipe(Effect.uninterruptible);

      return { outcome: HOST_CONNECT_OUTCOME.CONNECTED, deviceId: answer.deviceId } as const;
    case HOST_PAIRING_POLL_STATUS.DENIED:
      return { outcome: HOST_CONNECT_OUTCOME.DENIED } as const;
    default:
      return { outcome: HOST_CONNECT_OUTCOME.EXPIRED } as const;
  }
});

export const connectHostDevice = (input: HostConnectInput) =>
  connected(input).pipe(
    Effect.updateService(
      HttpClient.HttpClient,
      HttpClient.mapRequest(HttpClientRequest.setHeader(HOST_WIRE.VERSION_HEADER, input.version)),
    ),
  );
