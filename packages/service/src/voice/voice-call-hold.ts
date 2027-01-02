import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgentRouting, readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { spendVoiceMeter } from "@repo/database/models/quota";
import { endVoiceCall, type VoiceCallRow } from "@repo/database/models/voice-calls";
import { causeKind } from "@repo/runtime/effect";
import {
  type Cause,
  Clock,
  Duration,
  Effect,
  Fiber,
  Option,
  Queue,
  type Redacted,
  Schedule,
  Stream,
  SubscriptionRef,
} from "effect";
import type { ConnectClientEvent } from "openai/resources/live/sideband/sideband";
import { harnessOf } from "../agents/coder-host/native-runtime.js";
import { recordServerEventIn, SERVER_EVENT, voiceCallDurationOf } from "../events/server-events.js";
import { logStoreFailure } from "../http/store-failure.js";
import {
  closedSeconds,
  LIVE_SIDEBAND_EVENT,
  type LiveEvent,
  type LiveSideband,
  LiveSidebands,
  sessionGone,
} from "./live-sideband.js";
import { SIDEBAND_REATTACH, VOICE_CALL_LIMIT } from "./voice-call-bounds.js";

const MS_PER_SECOND = 1_000;

export interface VoiceCallHolder {
  readonly call: VoiceCallRow;
  readonly send: (event: ConnectClientEvent) => Effect.Effect<void>;
  readonly agentWorking: (working: boolean) => Effect.Effect<void>;
}

export type VoiceCallObserver<R> = (
  holder: VoiceCallHolder,
  events: Stream.Stream<LiveEvent>,
) => Effect.Effect<void, StoreFailure, R>;

const ENDED_SIDEBAND: LiveSideband = { events: Stream.empty, send: () => Effect.void };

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

const sleepUntil = (at: number) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Effect.sleep(Duration.millis(Math.max(0, at - now))),
  );

const ACTIVE: ReadonlySet<string> = new Set([
  LIVE_SIDEBAND_EVENT.RESUMED,
  LIVE_SIDEBAND_EVENT.INPUT_TRANSCRIPT_DELTA,
  LIVE_SIDEBAND_EVENT.OUTPUT_TRANSCRIPT_DELTA,
  LIVE_SIDEBAND_EVENT.DELEGATION_CREATED,
]);

interface LineActivity {
  readonly since: number;
  readonly agentWorking: boolean;
}

type LastActive = SubscriptionRef.SubscriptionRef<LineActivity>;

const activeAfter = Effect.fnUntraced(function* (lastActive: LastActive, type: string) {
  if (!ACTIVE.has(type)) return;
  const since = yield* Clock.currentTimeMillis;

  yield* SubscriptionRef.update(lastActive, (line) => ({ ...line, since }));
});

const idleFrom = (lastActive: LastActive) =>
  SubscriptionRef.changes(lastActive).pipe(
    Stream.switchMap(({ since, agentWorking }) =>
      agentWorking
        ? Stream.never
        : Stream.fromEffect(sleepUntil(since + Duration.toMillis(VOICE_CALL_LIMIT.IDLE))),
    ),
    Stream.runHead,
  );

export const holdVoiceCall = Effect.fn("voice/holdVoiceCall")(function* <R>(
  call: VoiceCallRow,
  key: Redacted.Redacted,
  observe: VoiceCallObserver<R>,
): Effect.fn.Return<void, StoreFailure, DatabaseServices | R> {
  const sidebands = yield* LiveSidebands;
  const attached = yield* SubscriptionRef.make(Option.none<LiveSideband>());

  const lastActive: LastActive = yield* SubscriptionRef.make({
    since: yield* Clock.currentTimeMillis,
    agentWorking: false,
  });

  const events = yield* Queue.unbounded<LiveEvent, Cause.Done>();
  const heard = new Set<string>();

  const send: VoiceCallHolder["send"] = (event) =>
    SubscriptionRef.changes(attached).pipe(
      Stream.flatMap(
        Option.match({ onNone: () => Stream.empty, onSome: (live) => Stream.succeed(live) }),
      ),
      Stream.runHead,
      Effect.flatMap(
        Option.match({ onNone: () => Effect.void, onSome: (live) => live.send(event) }),
      ),
    );

  const agentWorking: VoiceCallHolder["agentWorking"] = (working) =>
    Effect.flatMap(Clock.currentTimeMillis, (since) =>
      SubscriptionRef.updateSome(lastActive, (line) =>
        line.agentWorking === working
          ? Option.none()
          : Option.some({ since, agentWorking: working }),
      ),
    );

  const attach = sidebands.attach(call.liveSessionId, key).pipe(
    Effect.retry({
      schedule: Schedule.spaced(SIDEBAND_REATTACH.AGAIN),
      times: SIDEBAND_REATTACH.TIMES,
      while: (refused) => !sessionGone(refused),
    }),
  );

  const heardUntilDropped = Effect.gen(function* () {
    const live = yield* attach;
    yield* Effect.acquireRelease(SubscriptionRef.set(attached, Option.some(live)), () =>
      SubscriptionRef.set(attached, Option.none()),
    );

    let closed = Option.none<LiveEvent>();

    yield* Stream.runForEachWhile(live.events, (event) => {
      if (heard.has(event.eventId)) return Effect.succeed(true);
      heard.add(event.eventId);

      if (event.type === LIVE_SIDEBAND_EVENT.CLOSED) {
        closed = Option.some(event);

        return Effect.succeed(false);
      }

      return activeAfter(lastActive, event.type).pipe(
        Effect.andThen(Queue.offer(events, event)),
        Effect.as(true),
      );
    });

    return closed;
  }).pipe(Effect.scoped);

  const listened = Effect.gen(function* () {
    while (true) {
      const closed = yield* heardUntilDropped;

      if (Option.isSome(closed)) return closedSeconds(closed.value);
      yield* Effect.logWarning("a voice call's sideband dropped; it is attached again");
      yield* Effect.sleep(SIDEBAND_REATTACH.AGAIN);
    }
  }).pipe(
    Effect.catchTag("SidebandRefused", (refused) =>
      Effect.as(
        Effect.logWarning(
          `a voice call's sideband was refused with ${refused.status ?? "no status"}; the call is let go`,
        ),
        Option.none<number>(),
      ),
    ),
  );

  const closed = send({ type: LIVE_SIDEBAND_EVENT.CLOSE }).pipe(
    Effect.andThen(Effect.sleep(VOICE_CALL_LIMIT.CLOSE_WAIT)),
    Effect.timeoutOption(VOICE_CALL_LIMIT.CLOSE_WITHIN),
    Effect.as(Option.none<number>()),
  );

  const endsAt = call.startedAt.getTime() + Duration.toMillis(VOICE_CALL_LIMIT.LONGEST);

  const warned = sleepUntil(endsAt - Duration.toMillis(VOICE_CALL_LIMIT.WARN_AHEAD)).pipe(
    Effect.andThen(
      send({
        type: LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
        delegation_id: null,
        content: VOICE_CALL_LIMIT.WARNING,
      }),
    ),
    Effect.andThen(Effect.never),
  );

  const capped = Effect.raceFirst(warned, sleepUntil(endsAt)).pipe(
    Effect.andThen(Effect.logInfo("a voice call reached its longest length; the call is closed")),
    Effect.andThen(closed),
  );

  const idled = idleFrom(lastActive).pipe(
    Effect.andThen(Effect.logInfo("a voice call stood idle; the call is closed")),
    Effect.andThen(closed),
  );

  const observing = yield* Effect.forkChild(
    observe({ call, send, agentWorking }, Stream.fromQueue(events)),
  );

  const observed = Fiber.join(observing).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(`a voice call could not go on (${causeKind(cause)}); the call is closed`),
    ),
    Effect.andThen(closed),
  );

  const seconds = yield* Effect.raceAllFirst([listened, capped, idled, observed]);

  yield* SubscriptionRef.set(attached, Option.some(ENDED_SIDEBAND));
  yield* Queue.end(events);
  yield* Effect.timeoutOption(Fiber.await(observing), VOICE_CALL_LIMIT.DRAIN_WAIT);
  yield* endCall(call, seconds);
});
