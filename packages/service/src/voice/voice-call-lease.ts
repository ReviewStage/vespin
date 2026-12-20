import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgentRouting, readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { spendVoiceMeter } from "@repo/database/models/quota";
import {
  claimVoiceCallLease,
  endVoiceCall,
  readVoiceCall,
  saveVoiceCallState,
  type VoiceCallRow,
} from "@repo/database/models/voice-calls";
import { causeKind, failureKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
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
  Result,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import type { HttpClient } from "effect/http";
import { harnessOf } from "../agents/coder-host/native-runtime.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import type { HostedEnvironment } from "../environment.js";
import { recordServerEventIn, SERVER_EVENT, voiceCallDurationOf } from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { logStoreFailure } from "../http/store-failure.js";
import { QUEUE_ACKNOWLEDGED, queueConsumer } from "../queues/queue-consumer.js";
import {
  closedSeconds,
  LIVE_SIDEBAND_EVENT,
  type LiveEvent,
  LiveSidebands,
  sessionGone,
  startedConfig,
} from "./live-sideband.js";
import { VOICE_CALL_LEASE, VOICE_CALL_LIMIT } from "./voice-call-bounds.js";
import { voiceCallDelegations } from "./voice-call-delegations.js";
import type { VoiceCallHolder, VoiceCallObserver } from "./voice-call-holder.js";
import { vespinVoiceKey } from "./voice-key.js";

const MS_PER_SECOND = 1_000;

export type VoiceCallLeaseServices =
  | DatabaseServices
  | HostedEnvironment
  | HttpClient.HttpClient
  | GitHubApp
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

const AWAKE: ReadonlySet<string> = new Set([
  LIVE_SIDEBAND_EVENT.RESUMED,
  LIVE_SIDEBAND_EVENT.INPUT_TRANSCRIPT_DELTA,
  LIVE_SIDEBAND_EVENT.OUTPUT_TRANSCRIPT_DELTA,
  LIVE_SIDEBAND_EVENT.DELEGATION_CREATED,
]);

const standbyAfter = Effect.fnUntraced(function* (
  call: VoiceCallRow,
  standby: SubscriptionRef.SubscriptionRef<Option.Option<number>>,
  type: string,
) {
  const since = yield* SubscriptionRef.get(standby);

  if (AWAKE.has(type) && Option.isSome(since)) {
    yield* SubscriptionRef.set(standby, Option.none());
    yield* saveVoiceCallState(call.id, call.leaseEpoch, { pausedAt: null });

    return;
  }

  if (type !== LIVE_SIDEBAND_EVENT.PAUSED || Option.isSome(since)) return;
  const now = yield* Clock.currentTimeMillis;
  yield* SubscriptionRef.set(standby, Option.some(now));
  yield* saveVoiceCallState(call.id, call.leaseEpoch, { pausedAt: new Date(now) });
});

const idleFrom = (standby: SubscriptionRef.SubscriptionRef<Option.Option<number>>) =>
  SubscriptionRef.changes(standby).pipe(
    Stream.switchMap(
      Option.match({
        onNone: () => Stream.empty,
        onSome: (since) =>
          Stream.fromEffect(sleepUntil(since + Duration.toMillis(VOICE_CALL_LIMIT.IDLE))),
      }),
    ),
    Stream.runHead,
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
  const key = yield* vespinVoiceKey;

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
      const claimedAt = yield* Clock.currentTimeMillis;
      const tally = new Map<string, number>();

      const tallied = (event: LiveEvent) =>
        Effect.gen(function* () {
          const count = tally.get(event.type) ?? 0;
          tally.set(event.type, count + 1);

          if (count > 0) return;
          const now = yield* Clock.currentTimeMillis;
          const first = `a voice call's first ${event.type} at ${now - claimedAt} ms`;

          yield* Effect.logInfo(
            event.type === LIVE_SIDEBAND_EVENT.STARTED
              ? `${first}: ${startedConfig(event)}`
              : first,
          );
        });

      const tallyLogged = Effect.suspend(() =>
        Effect.logInfo(
          `a voice call's sideband events: ${[...tally].map(([type, count]) => `${type}: ${count}`).join(", ")}`,
        ),
      );

      const standby = yield* SubscriptionRef.make(
        Option.map(Option.fromNullishOr(call.pausedAt), (since) => since.getTime()),
      );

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
            return tallied(event).pipe(
              Effect.andThen(standbyAfter(call, standby, event.type)),
              Effect.andThen(observing.observe(event)),
              Effect.map(() => !lost),
            );
          }

          closed = true;
          seconds = closedSeconds(event);

          return Effect.as(tallied(event), false);
        });

        if (closed) {
          yield* endCall(call, seconds);

          return VOICE_CALL_HELD.ENDED;
        }

        if (lost) return VOICE_CALL_HELD.STALE;

        return yield* new SidebandDropped();
      });

      const closed = Effect.gen(function* () {
        if (!(yield* holder.send({ type: LIVE_SIDEBAND_EVENT.CLOSE }))) {
          return VOICE_CALL_HELD.STALE;
        }

        yield* Effect.sleep(VOICE_CALL_LEASE.CLOSE_WAIT);

        if (!(yield* stillHolds)) return VOICE_CALL_HELD.STALE;
        yield* endCall(call, Option.none());

        return VOICE_CALL_HELD.CLOSED;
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

        return yield* closed;
      });

      const endsAt = call.startedAt.getTime() + Duration.toMillis(VOICE_CALL_LIMIT.LONGEST);
      const warnAt = endsAt - Duration.toMillis(VOICE_CALL_LIMIT.WARN_AHEAD);

      const capped = Effect.gen(function* () {
        if (claimedAt <= warnAt) {
          yield* sleepUntil(warnAt);

          const warning = {
            type: LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
            delegation_id: null,
            content: VOICE_CALL_LIMIT.WARNING,
          };

          if (!(yield* holder.send(warning))) return VOICE_CALL_HELD.STALE;
        }

        yield* sleepUntil(endsAt);
        yield* Effect.logInfo("a voice call reached its longest length; the call is closed");

        return yield* closed;
      });

      const idled = Effect.gen(function* () {
        yield* idleFrom(standby);
        yield* Effect.logInfo("a voice call stood idle on standby; the call is closed");

        return yield* closed;
      });

      const beside = Effect.as(observing.beside, VOICE_CALL_HELD.STALE);

      return yield* Effect.raceAllFirst([listened, held, capped, idled, beside]).pipe(
        Effect.ensuring(tallyLogged),
      );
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
