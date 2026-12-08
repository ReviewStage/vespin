import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgentRouting, readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { spendVoiceMeter } from "@repo/database/models/quota";
import {
  claimVoiceCallLease,
  endVoiceCall,
  readVoiceCall,
  type VoiceCallRow,
} from "@repo/database/models/voice-calls";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { causeKind, failureKind } from "@repo/runtime/effect";
import type { Sandbox, SandboxRegistry } from "@repo/sandbox";
import { send } from "@vercel/queue";
import {
  Cause,
  Clock,
  Config,
  ConfigProvider,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  type Redacted,
  Result,
  Schema,
  Stream,
} from "effect";
import type { HttpClient } from "effect/http";
import { ownApiKeyOf } from "../accounts/own-api-key.js";
import { harnessOf } from "../agents/coder-host/native-runtime.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { HostedEnvironment } from "../environment.js";
import { recordServerEventIn, SERVER_EVENT, voiceCallDurationOf } from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { logStoreFailure } from "../http/store-failure.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import { closedSeconds, LIVE_SIDEBAND_EVENT, LiveSidebands, sessionGone } from "./live-sideband.js";
import { VOICE_CALL_LEASE } from "./voice-call-bounds.js";
import { voiceCallDelegations } from "./voice-call-delegations.js";
import type { VoiceCallHolder, VoiceCallObserver } from "./voice-call-holder.js";

const MS_PER_SECOND = 1_000;

export type VoiceCallLeaseServices =
  | DatabaseServices
  | HostedEnvironment
  | HttpClient.HttpClient
  | GitHubApp
  | Sandbox
  | SandboxRegistry;

export const VOICE_CALL_HELD = {
  HANDED_OVER: "handed-over",
  ENDED: "ended",
  CLOSED: "closed",
  STALE: "stale",
  GONE: "gone",
} as const;

export type VoiceCallHeld = (typeof VOICE_CALL_HELD)[keyof typeof VOICE_CALL_HELD];

const VoiceCallLeaseMessageSchema = Schema.Struct({
  callId: Schema.String,
  callerId: Schema.String,
  epoch: Schema.Int,
});

export type VoiceCallLeaseMessage = typeof VoiceCallLeaseMessageSchema.Type;

export interface VoiceCallLease extends VoiceCallLeaseMessage {
  readonly delivery: number;
}

export class VoiceCallLeaseNotPublished extends Data.TaggedError("VoiceCallLeaseNotPublished")<{
  readonly reason: string;
}> {}

class SidebandDropped extends Data.TaggedError("SidebandDropped") {}

class SidebandUnattached extends Data.TaggedError("SidebandUnattached")<{
  readonly status: number | undefined;
}> {}

interface VoiceCallLeasesService {
  readonly publish: (
    lease: VoiceCallLeaseMessage,
  ) => Effect.Effect<void, VoiceCallLeaseNotPublished, VoiceCallLeaseServices>;
}

const endCall = Effect.fnUntraced(function* (
  call: VoiceCallRow,
  seconds: Option.Option<number>,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  const routing = yield* readAgentRouting(call.callerId, call.agentId).pipe(
    Effect.catch((failure) => Effect.as(logStoreFailure(failure), Option.none())),
  );

  const workspace = yield* readVisibleAgentWorkspace(call.callerId, call.agentId).pipe(
    Effect.catch((failure) => Effect.as(logStoreFailure(failure), Option.none())),
  );

  const deleted = yield* endVoiceCall(call.callerId, call.id);

  if (!deleted || Option.isNone(seconds)) return;
  const now = yield* Clock.currentTimeMillis;

  yield* spendVoiceMeter({ userId: call.callerId, seconds: seconds.value, now }).pipe(
    Effect.catch(logStoreFailure),
  );

  const harness = Option.flatMapNullishOr(routing, (agent) => harnessOf(agent.runtime));

  if (Option.isNone(harness)) return;

  yield* recordServerEventIn(SERVER_EVENT.VOICE_CALL, call.callerId, Effect.succeed(workspace), {
    duration: voiceCallDurationOf(seconds.value * MS_PER_SECOND),
    harness: harness.value,
  });
});

const callerKey = Effect.fnUntraced(function* (callerId: string) {
  const environment = yield* HostedEnvironment;
  const key = yield* ownApiKeyOf(callerId, PROVIDER_KEY_PROVIDER.OPENAI, environment);

  return key === undefined || key === PROVIDER_KEY_UNREADABLE
    ? Option.none<Redacted.Redacted>()
    : Option.some(key);
});

const claimLease = Effect.fnUntraced(function* (
  lease: VoiceCallLease,
  standing: VoiceCallRow,
  startedAt: number,
) {
  const until = new Date(startedAt + VOICE_CALL_LEASE.MAX_DURATION_SECONDS * MS_PER_SECOND);
  const epoch = lease.delivery > 1 ? standing.leaseEpoch : lease.epoch;

  return yield* claimVoiceCallLease(lease.callId, epoch, until);
});

const sleepUntil = (at: number) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Effect.sleep(Duration.millis(Math.max(0, at - now))),
  );

export const VoiceCallLeases = Context.Reference<VoiceCallLeasesService>(
  "@repo/service/VoiceCallLeases",
  { defaultValue: () => ({ publish: inProcessPublish }) },
);

export const holdVoiceCall = Effect.fn("voice/holdVoiceCall")(function* <R>(
  lease: VoiceCallLease,
  observe: VoiceCallObserver<R>,
): Effect.fn.Return<
  VoiceCallHeld,
  StoreFailure | SidebandDropped | SidebandUnattached,
  VoiceCallLeaseServices | R
> {
  const startedAt = yield* Clock.currentTimeMillis;
  const standing = yield* readVoiceCall(lease.callerId, lease.callId);

  if (Option.isNone(standing)) return VOICE_CALL_HELD.GONE;
  const key = yield* callerKey(lease.callerId);

  if (Option.isNone(key)) {
    yield* Effect.logWarning("a voice call's key can no longer be opened; the call is let go");
    yield* endCall(standing.value, Option.none());

    return VOICE_CALL_HELD.GONE;
  }

  const sidebands = yield* LiveSidebands;

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const attached = yield* Effect.result(
        sidebands.attach(standing.value.liveSessionId, key.value),
      );

      if (Result.isFailure(attached) && !sessionGone(attached.failure, lease.delivery)) {
        return yield* new SidebandUnattached({ status: attached.failure.status });
      }

      const claimed = yield* claimLease(lease, standing.value, startedAt);

      if (Option.isNone(claimed)) return VOICE_CALL_HELD.STALE;
      const call = claimed.value;

      if (Result.isFailure(attached)) {
        yield* endCall(call, Option.none());

        return VOICE_CALL_HELD.GONE;
      }

      const sideband = attached.success;
      let lost = false;

      const stillHolds = Effect.gen(function* () {
        const now = yield* readVoiceCall(call.callerId, call.id);
        const holds = Option.exists(now, (row) => row.leaseEpoch === call.leaseEpoch);

        if (!holds) lost = true;

        return holds;
      });

      const holder: VoiceCallHolder = {
        call,
        holds: stillHolds,
        send: (event) =>
          Effect.gen(function* () {
            if (!(yield* stillHolds)) return false;
            yield* sideband.send(event);

            return true;
          }),
      };

      const observing = yield* observe(holder);

      const listened = Effect.gen(function* () {
        let seconds = Option.none<number>();
        let closed = false;

        yield* Stream.runForEachWhile(sideband.events, (event) => {
          if (event.type !== LIVE_SIDEBAND_EVENT.CLOSED) {
            return Effect.map(observing.observe(event), () => !lost);
          }

          closed = true;
          seconds = closedSeconds(event);

          return Effect.succeed(false);
        });

        if (closed) {
          yield* endCall(call, seconds);

          return VOICE_CALL_HELD.ENDED;
        }

        if (lost) return VOICE_CALL_HELD.STALE;

        return yield* new SidebandDropped();
      });

      const held = Effect.gen(function* () {
        yield* sleepUntil(startedAt + Duration.toMillis(VOICE_CALL_LEASE.HAND_OVER_AFTER));
        const leases = yield* VoiceCallLeases;

        const published = yield* Effect.result(
          leases.publish({ callId: call.id, callerId: call.callerId, epoch: call.leaseEpoch }),
        );

        if (Result.isSuccess(published)) {
          yield* sleepUntil(startedAt + Duration.toMillis(VOICE_CALL_LEASE.LET_GO_AFTER));

          return VOICE_CALL_HELD.HANDED_OVER;
        }

        yield* Effect.logWarning(
          `a voice call's next lease was not published (${published.failure.reason}); the call is closed`,
        );

        if (!(yield* holder.send({ type: LIVE_SIDEBAND_EVENT.CLOSE }))) {
          return VOICE_CALL_HELD.STALE;
        }

        yield* Effect.sleep(VOICE_CALL_LEASE.CLOSE_WAIT);

        if (!(yield* stillHolds)) return VOICE_CALL_HELD.STALE;
        yield* endCall(call, Option.none());

        return VOICE_CALL_HELD.CLOSED;
      });

      const beside = Effect.as(observing.beside, VOICE_CALL_HELD.STALE);

      return yield* Effect.raceFirst(Effect.raceFirst(listened, held), beside);
    }),
  );
});

const consumeVoiceCallLease = (lease: VoiceCallLease) =>
  holdVoiceCall(lease, voiceCallDelegations).pipe(
    Effect.annotateLogs({ callId: lease.callId, epoch: lease.epoch }),
  );

const vercelPublish = (lease: VoiceCallLeaseMessage) =>
  Effect.tryPromise(() => send(VOICE_CALL_LEASE.TOPIC, lease)).pipe(
    Effect.timeoutOption(VOICE_CALL_LEASE.PUBLISH_WAIT),
    Effect.mapError((failure) => new VoiceCallLeaseNotPublished({ reason: failureKind(failure) })),
    Effect.flatMap((sent) =>
      Option.isSome(sent)
        ? Effect.void
        : Effect.fail(
            new VoiceCallLeaseNotPublished({ reason: "the publish outlasted its bound" }),
          ),
    ),
  );

const deliveredInProcess = (message: VoiceCallLeaseMessage) =>
  Effect.gen(function* () {
    const until =
      (yield* Clock.currentTimeMillis) + Duration.toMillis(VOICE_CALL_LEASE.LET_GO_AFTER);

    let delivery = 1;

    while (true) {
      const failed = yield* consumeVoiceCallLease({ ...message, delivery }).pipe(
        Effect.as(false),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(
                  `a voice call's lease will be delivered again: ${causeKind(cause)}`,
                ),
                true,
              ),
        ),
      );

      if (!failed) return;
      yield* Effect.sleep(VOICE_CALL_LEASE.FAILED_AGAIN);
      delivery += 1;

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  });

function inProcessPublish(
  message: VoiceCallLeaseMessage,
): Effect.Effect<void, never, VoiceCallLeaseServices> {
  return Effect.gen(function* () {
    const services = yield* Effect.context<VoiceCallLeaseServices>();
    yield* Effect.forkDetach(deliveredInProcess(message).pipe(Effect.provideContext(services)));
  });
}

export const voiceCallLeasesFromEnvironment = Layer.effect(
  VoiceCallLeases,
  Effect.map(
    Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
    (deployment): VoiceCallLeasesService => ({
      publish: Option.exists(
        deployment,
        (named) =>
          named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      )
        ? vercelPublish
        : inProcessPublish,
    }),
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

export function voiceCallLeasesHandler(
  services: Context.Context<VoiceCallLeaseServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    (message, deliveryCount) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(
          Schema.decodeUnknownEffect(VoiceCallLeaseMessageSchema)(message),
        );

        if (Option.isNone(decoded)) {
          yield* Effect.logError("a voice-calls message did not decode; it is dropped");

          return QUEUE_ACKNOWLEDGED;
        }

        yield* consumeVoiceCallLease({ ...decoded.value, delivery: deliveryCount }).pipe(
          Effect.tapCause((cause) =>
            Effect.logWarning(`a voice call's lease will be delivered again: ${causeKind(cause)}`),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    VOICE_CALL_LEASE.FAILED_AGAIN,
  );
}
