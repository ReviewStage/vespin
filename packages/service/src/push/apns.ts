import { createPrivateKey, createSign, type KeyObject } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  deletePushDeviceToken,
  recordPushDelivered,
  recordPushFailed,
} from "@repo/database/models/push-device-store";
import {
  PUSH_ENVIRONMENT,
  PUSH_FAILURE_REASON,
  type PushEnvironment,
} from "@repo/features/push-device-wire";
import { isRecord, text, unparsedWire, type WireRecord, type WireValue } from "@repo/wire";
import * as Sentry from "@sentry/effect";
import {
  Clock,
  Config,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Ref,
  Result,
} from "effect";
import { present } from "../environment.js";

const APNS_ENVIRONMENT = {
  KEY_ID: "APNS_KEY_ID",
  TEAM_ID: "APNS_TEAM_ID",
  PRIVATE_KEY: "APNS_PRIVATE_KEY",
  BUNDLE_ID: "APNS_BUNDLE_ID",
} as const;

const APNS_HOST = {
  [PUSH_ENVIRONMENT.PRODUCTION]: "api.push.apple.com",
  [PUSH_ENVIRONMENT.SANDBOX]: "api.sandbox.push.apple.com",
} as const satisfies Record<PushEnvironment, string>;

export const APNS_PUSH_TYPE = {
  ALERT: "alert",
  BACKGROUND: "background",
  LIVE_ACTIVITY: "liveactivity",
} as const;

type ApnsPushType = (typeof APNS_PUSH_TYPE)[keyof typeof APNS_PUSH_TYPE];

export const APNS_INTERRUPTION_LEVEL = {
  PASSIVE: "passive",
} as const;

type ApnsInterruptionLevel = (typeof APNS_INTERRUPTION_LEVEL)[keyof typeof APNS_INTERRUPTION_LEVEL];

export const APNS_PRIORITY = {
  IMMEDIATE: 10,
  CONSERVE_POWER: 5,
  PRIORITIZE_POWER: 1,
} as const;

export type ApnsPriority = (typeof APNS_PRIORITY)[keyof typeof APNS_PRIORITY];

const DEFAULT_PRIORITY = {
  [APNS_PUSH_TYPE.ALERT]: APNS_PRIORITY.IMMEDIATE,
  [APNS_PUSH_TYPE.BACKGROUND]: APNS_PRIORITY.CONSERVE_POWER,
  [APNS_PUSH_TYPE.LIVE_ACTIVITY]: APNS_PRIORITY.IMMEDIATE,
} as const satisfies Record<ApnsPushType, ApnsPriority>;

const APNS_EXPIRATION = {
  NOW_OR_NEVER: 0,
} as const;

const LIVE_ACTIVITY_TOPIC_SUFFIX = ".push-type.liveactivity";

const APNS_PROVIDER_TOKEN_LIFETIME = Duration.minutes(50);

export const APNS_REQUEST_TIMEOUT = Duration.seconds(10);

const TOKEN_GONE_REASONS: ReadonlySet<string> = new Set(["Unregistered", "BadDeviceToken"]);

export const APNS_DELIVERY = {
  DELIVERED: "delivered",
  TOKEN_GONE: "token-gone",
  REFUSED: "refused",
  FAILED: "failed",
  UNAVAILABLE: "unavailable",
} as const;

export type ApnsDelivery = (typeof APNS_DELIVERY)[keyof typeof APNS_DELIVERY];

const PUSH_METRIC = {
  SENT: "app.push.sent",
  LATENCY_MILLIS: "app.push.latency_ms",
  TOKEN_GONE: "app.push.token_gone",
} as const;

interface PushDeviceAddress {
  readonly token: string;
  readonly environment: PushEnvironment;
  readonly bundleId: string;
}

export const APNS_LIVE_ACTIVITY_EVENT = {
  START: "start",
  UPDATE: "update",
  END: "end",
} as const;

type ApnsLiveActivityEvent =
  (typeof APNS_LIVE_ACTIVITY_EVENT)[keyof typeof APNS_LIVE_ACTIVITY_EVENT];

interface ApnsAps {
  readonly alert?: {
    readonly title: string;
    readonly subtitle?: string;
    readonly body?: string;
  };
  readonly badge?: number;
  readonly sound?: string;
  readonly "interruption-level"?: ApnsInterruptionLevel;
  readonly category?: string;
  readonly "thread-id"?: string;
  readonly "mutable-content"?: 1;
  readonly "content-available"?: 1;
  readonly timestamp?: number;
  readonly event?: ApnsLiveActivityEvent;
  readonly "content-state"?: WireRecord;
  readonly "stale-date"?: number;
  readonly "dismissal-date"?: number;
  readonly "attributes-type"?: string;
  readonly attributes?: WireRecord;
  readonly "input-push-token"?: 1;
}

export interface ApnsPayload {
  readonly aps: ApnsAps;
  readonly [key: string]: WireValue | ApnsAps;
}

export interface ApnsNotification {
  readonly device: PushDeviceAddress;
  readonly pushType: ApnsPushType;
  readonly payload: ApnsPayload;
  readonly collapseId?: string;
  readonly priority?: ApnsPriority;
  readonly expiration?: number;
}

interface ApnsSenderValues {
  readonly send: (
    notification: ApnsNotification,
  ) => Effect.Effect<ApnsDelivery, never, DatabaseServices>;
}

export class ApnsSender extends Context.Service<ApnsSender, ApnsSenderValues>()("ApnsSender") {}

export interface ApnsRequest {
  readonly host: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface ApnsAnswer {
  readonly status: number;
  readonly body: string;
}

export class ApnsTransportFailure extends Data.TaggedError("ApnsTransportFailure")<{
  readonly errorName: string | undefined;
}> {}

interface ApnsTransportValues {
  readonly send: (request: ApnsRequest) => Effect.Effect<ApnsAnswer, ApnsTransportFailure>;
}

export class ApnsTransport extends Context.Service<ApnsTransport, ApnsTransportValues>()(
  "ApnsTransport",
) {}

interface ApnsCredentials {
  readonly keyId: string;
  readonly teamId: string;
  readonly signingKey: KeyObject;
  readonly bundleId: string;
}

interface ProviderToken {
  readonly value: Redacted.Redacted;
  readonly issuedAt: number;
}

function unsetMessage(missing: readonly string[]): string {
  return `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set, so no push is sent to a phone.`;
}

function signingKeyOf(pem: string): KeyObject | undefined {
  const parsed = Result.try(() => createPrivateKey(pem.replaceAll("\\n", "\n")));

  return Result.isSuccess(parsed) ? parsed.success : undefined;
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function signProviderToken(credentials: ApnsCredentials, nowMs: number): Redacted.Redacted {
  const header = base64url(JSON.stringify({ alg: "ES256", kid: credentials.keyId }));

  const claims = base64url(
    JSON.stringify({ iss: credentials.teamId, iat: Math.floor(nowMs / 1000) }),
  );

  const signature = createSign("SHA256")
    .update(`${header}.${claims}`)
    .end()
    .sign({ key: credentials.signingKey, dsaEncoding: "ieee-p1363" });

  return Redacted.make(`${header}.${claims}.${base64url(signature)}`);
}

function reasonOf(body: string): string | undefined {
  const parsed = Result.try(() => JSON.parse(body));

  if (Result.isFailure(parsed)) return undefined;
  const wire = unparsedWire(parsed.success);

  return isRecord(wire) ? text(wire.reason) : undefined;
}

function topicOf(bundleId: string, pushType: ApnsPushType): string {
  return pushType === APNS_PUSH_TYPE.LIVE_ACTIVITY
    ? `${bundleId}${LIVE_ACTIVITY_TOPIC_SUFFIX}`
    : bundleId;
}

function headersOf(
  notification: ApnsNotification,
  bundleId: string,
  providerToken: Redacted.Redacted,
) {
  return {
    authorization: `bearer ${Redacted.value(providerToken)}`,
    "apns-topic": topicOf(bundleId, notification.pushType),
    "apns-push-type": notification.pushType,
    "apns-priority": String(notification.priority ?? DEFAULT_PRIORITY[notification.pushType]),
    "apns-expiration": String(notification.expiration ?? APNS_EXPIRATION.NOW_OR_NEVER),
    "content-type": "application/json",
    ...(notification.collapseId === undefined
      ? undefined
      : { "apns-collapse-id": notification.collapseId }),
  } satisfies Readonly<Record<string, string>>;
}

function recorded(
  record: Effect.Effect<void, unknown, DatabaseServices>,
  delivery: ApnsDelivery,
): Effect.Effect<ApnsDelivery, never, DatabaseServices> {
  return record.pipe(
    Effect.catch((failure) => Effect.logWarning("a push's outcome was not recorded", failure)),
    Effect.as(delivery),
  );
}

function failed(
  device: PushDeviceAddress,
  delivery: ApnsDelivery,
  reason: string,
): Effect.Effect<ApnsDelivery, never, DatabaseServices> {
  return recorded(recordPushFailed(device, reason), delivery);
}

function counted(send: ApnsSenderValues["send"]): ApnsSenderValues {
  return {
    send: (notification) =>
      Effect.tap(send(notification), (outcome) =>
        Effect.sync(() => {
          const kind = notification.pushType;
          Sentry.metrics.count(PUSH_METRIC.SENT, 1, { attributes: { kind, outcome } });

          if (outcome === APNS_DELIVERY.TOKEN_GONE) {
            Sentry.metrics.count(PUSH_METRIC.TOKEN_GONE, 1, { attributes: { kind } });
          }
        }),
      ),
  };
}

const answerTimed = <A, E, R>(
  kind: ApnsPushType,
  request: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(Clock.monotonicTimeNanos, (began) =>
    Effect.onExit(request, () =>
      Effect.map(Clock.monotonicTimeNanos, (ended) => {
        Sentry.metrics.distribution(
          PUSH_METRIC.LATENCY_MILLIS,
          Duration.toMillis(Duration.nanos(ended - began)),
          { unit: "millisecond", attributes: { kind } },
        );
      }),
    ),
  ).pipe(Effect.withSpan("web/apnsRequest", { kind: "client", attributes: { kind } }));

const unavailableSender = counted(({ device }) =>
  failed(device, APNS_DELIVERY.UNAVAILABLE, PUSH_FAILURE_REASON.UNCONFIGURED),
);

const apnsSender = Effect.fnUntraced(function* (
  credentials: ApnsCredentials,
  transport: ApnsTransportValues,
): Effect.fn.Return<ApnsSenderValues> {
  const held = yield* Ref.make<ProviderToken | undefined>(undefined);

  const providerToken = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const standing = yield* Ref.get(held);

    if (
      standing !== undefined &&
      now - standing.issuedAt < Duration.toMillis(APNS_PROVIDER_TOKEN_LIFETIME)
    ) {
      return standing.value;
    }

    const signed = { value: signProviderToken(credentials, now), issuedAt: now };
    yield* Ref.set(held, signed);

    return signed.value;
  });

  const tokenGone = (device: PushDeviceAddress) =>
    deletePushDeviceToken(device).pipe(
      Effect.catch((failure) => Effect.logWarning("a gone push token was not deleted", failure)),
      Effect.as(APNS_DELIVERY.TOKEN_GONE),
    );

  const send = Effect.fn("web/apnsSend")(function* (
    notification: ApnsNotification,
  ): Effect.fn.Return<ApnsDelivery, never, DatabaseServices> {
    const { device } = notification;

    if (device.bundleId !== credentials.bundleId) {
      yield* Effect.logWarning("a push to a phone of another app was not sent");

      return yield* failed(device, APNS_DELIVERY.REFUSED, PUSH_FAILURE_REASON.OTHER_APP);
    }

    const token = yield* providerToken;

    const answered = yield* answerTimed(
      notification.pushType,
      transport.send({
        host: APNS_HOST[device.environment],
        path: `/3/device/${device.token}`,
        headers: headersOf(notification, credentials.bundleId, token),
        body: JSON.stringify(notification.payload),
      }),
    ).pipe(Effect.result);

    if (Result.isFailure(answered)) {
      yield* Effect.logWarning(
        `a push did not reach Apple: ${answered.failure.errorName ?? "no answer"}`,
      );

      return yield* failed(device, APNS_DELIVERY.FAILED, PUSH_FAILURE_REASON.NO_ANSWER);
    }

    const { status, body } = answered.success;

    if (status === 200) {
      return yield* recorded(recordPushDelivered(device), APNS_DELIVERY.DELIVERED);
    }

    const reason = reasonOf(body);

    if (status === 410 || (reason !== undefined && TOKEN_GONE_REASONS.has(reason))) {
      return yield* tokenGone(device);
    }

    yield* Effect.logWarning(
      `a push was answered ${status}${reason === undefined ? "" : ` ${reason}`}`,
    );

    return yield* failed(
      device,
      status === 400 || status === 403 ? APNS_DELIVERY.REFUSED : APNS_DELIVERY.FAILED,
      reason ?? String(status),
    );
  });

  return counted(send);
});

export const apnsSenderFromEnvironment: Layer.Layer<ApnsSender, never, ApnsTransport> =
  Layer.effect(
    ApnsSender,
    Effect.gen(function* () {
      const read = yield* Config.all({
        keyId: Config.option(Config.String(APNS_ENVIRONMENT.KEY_ID)),
        teamId: Config.option(Config.String(APNS_ENVIRONMENT.TEAM_ID)),
        privateKey: Config.option(Config.Redacted(APNS_ENVIRONMENT.PRIVATE_KEY)),
        bundleId: Config.option(Config.String(APNS_ENVIRONMENT.BUNDLE_ID)),
      }).pipe(
        Effect.orElseSucceed(() => ({
          keyId: Option.none(),
          teamId: Option.none(),
          privateKey: Option.none(),
          bundleId: Option.none(),
        })),
      );

      const keyId = present(read.keyId);
      const teamId = present(read.teamId);
      const pem = present(Option.map(read.privateKey, Redacted.value));
      const bundleId = present(read.bundleId);

      const missing = [
        [APNS_ENVIRONMENT.KEY_ID, keyId],
        [APNS_ENVIRONMENT.TEAM_ID, teamId],
        [APNS_ENVIRONMENT.PRIVATE_KEY, pem],
        [APNS_ENVIRONMENT.BUNDLE_ID, bundleId],
      ] as const;

      const unset = missing.flatMap(([name, value]) => (value === undefined ? [name] : []));

      if (
        unset.length > 0 ||
        keyId === undefined ||
        teamId === undefined ||
        pem === undefined ||
        bundleId === undefined
      ) {
        yield* Effect.logWarning(unsetMessage(unset));

        return unavailableSender;
      }

      const signingKey = signingKeyOf(pem);

      if (signingKey === undefined) {
        yield* Effect.logError(
          `${APNS_ENVIRONMENT.PRIVATE_KEY} is not a private key, so no push is sent to a phone.`,
        );

        return unavailableSender;
      }

      const transport = yield* ApnsTransport;

      return yield* apnsSender({ keyId, teamId, signingKey, bundleId }, transport);
    }),
  );
