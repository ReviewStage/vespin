import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { claimVoiceCallLease, readVoiceCall } from "@repo/database/models/voice-calls";
import { hostedUsage } from "@repo/database/schemas/usage";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Deferred, Effect, Fiber, Layer, Option, Queue } from "effect";
import { TestClock } from "effect/testing";
import { HostedEnvironment } from "../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_VOICE_CALL_DURATION,
} from "../events/server-events.js";
import { githubReaching } from "../testing/github-app-fake.js";
import {
  fakeLiveSession,
  LIVE_REPLAYED,
  openVoiceCall,
  VOICE_CALLER_ENVIRONMENT,
} from "../testing/voice-callers.js";
import { LIVE_SIDEBAND_EVENT, LiveSidebands, SidebandRefused } from "./live-sideband.js";
import { VOICE_CALL_LEASE } from "./voice-call-bounds.js";
import type { VoiceCallObserver } from "./voice-call-holder.js";
import {
  holdVoiceCall,
  VOICE_CALL_HELD,
  type VoiceCallLeaseMessage,
  VoiceCallLeaseNotPublished,
  VoiceCallLeases,
} from "./voice-call-lease.js";

const ANALYTICS = recordingProductAnalytics();

const SPOKEN = "session.input_transcript.delta";

const THINKING = "session.thinking.append";

interface Heard {
  readonly eventId: string;
  readonly epoch: number;
}

const recordingLeases = (takes: boolean) =>
  Effect.map(Queue.unbounded<VoiceCallLeaseMessage>(), (published) => {
    const layer = Layer.succeed(VoiceCallLeases, {
      publish: (lease) =>
        takes
          ? Effect.asVoid(Queue.offer(published, lease))
          : Effect.fail(new VoiceCallLeaseNotPublished({ reason: "refused" })),
    });

    return { published, layer };
  });

const hearing = Effect.map(Queue.unbounded<Heard>(), (heard) => {
  const observe: VoiceCallObserver<never> = (holder) =>
    Effect.succeed({
      observe: (event) =>
        Effect.asVoid(
          Queue.offer(heard, { eventId: event.eventId, epoch: holder.call.leaseEpoch }),
        ),
      beside: Effect.never,
    });

  return { heard, observe };
});

const nextHeard = (heard: Queue.Queue<Heard>, count: number) =>
  Effect.forEach(Array.from({ length: count }), () => Queue.take(heard));

const metered = (callerId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ voiceSeconds: hostedUsage.voiceSeconds })
      .from(hostedUsage)
      .where(eq(hostedUsage.userId, callerId)),
  );

const countedCalls = (callerId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === callerId && event.name === SERVER_EVENT.VOICE_CALL)
    .map((event) => ({ workspaceId: event.workspaceId, ...event.properties }));

const world = (
  session: ReturnType<typeof fakeLiveSession>,
  leases: { readonly layer: Layer.Layer<never> },
) =>
  Layer.mergeAll(
    Layer.succeed(HostedEnvironment, VOICE_CALLER_ENVIRONMENT),
    session.layer,
    leases.layer,
    ANALYTICS.layer,
  );

const SUITE = Layer.mergeAll(getTestDB(), githubReaching([]).layer, memorySandbox().layer);

it.layer(SUITE)("a voice call held lease by lease", (it) => {
  it.effect(
    "a lease hands the call to the next, which attaches before it lets go, every event is heard, and a close both hear keeps the seconds once",
    () =>
      Effect.gen(function* () {
        const { call, callerId, workspaceId } = yield* openVoiceCall;
        const session = fakeLiveSession(754.5);
        const leases = yield* recordingLeases(true);
        const { heard, observe } = yield* hearing;

        yield* Effect.gen(function* () {
          const first = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
          );

          const said = [yield* session.say(SPOKEN)];
          yield* nextHeard(heard, 1);
          said.push(yield* session.say(SPOKEN));
          yield* nextHeard(heard, 1);

          yield* TestClock.adjust(VOICE_CALL_LEASE.HAND_OVER_AFTER);
          const next = yield* Queue.take(leases.published);
          assert.deepEqual(next, { callId: call.id, callerId, epoch: 2 });

          const second = yield* Effect.forkChild(holdVoiceCall({ ...next, delivery: 1 }, observe));

          const replayed = yield* nextHeard(heard, LIVE_REPLAYED);
          assert.deepEqual(replayed, [
            { eventId: said[0], epoch: 3 },
            { eventId: said[1], epoch: 3 },
          ]);

          said.push(yield* session.say(SPOKEN));
          const overlapped = yield* nextHeard(heard, 2);
          assert.deepEqual(overlapped.map((one) => one.epoch).sort(), [2, 3]);
          assert.deepEqual(
            overlapped.map((one) => one.eventId),
            [said[2], said[2]],
          );

          yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 754.5 } });
          assert.equal(yield* Fiber.join(first), VOICE_CALL_HELD.ENDED);
          assert.equal(yield* Fiber.join(second), VOICE_CALL_HELD.ENDED);
        }).pipe(Effect.provide(world(session, leases)));

        assert.equal(Option.isNone(yield* readVoiceCall(callerId, call.id)), true);
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 754.5 }]);
        assert.deepEqual(countedCalls(callerId), [
          {
            workspaceId,
            duration: SERVER_VOICE_CALL_DURATION.UNDER_15M,
            harness: RUNNER_HARNESS.CLAUDE_CODE,
          },
        ]);
        assert.deepEqual(session.sent, []);
      }),
  );

  it.effect("a holder whose epoch was taken says nothing more and lets go", () =>
    Effect.gen(function* () {
      const { call, callerId } = yield* openVoiceCall;
      const session = fakeLiveSession(10);
      const leases = yield* recordingLeases(true);
      const told = yield* Queue.unbounded<boolean>();

      const observe: VoiceCallObserver<DatabaseServices> = (holder) =>
        Effect.succeed({
          observe: () =>
            Effect.flatMap(holder.send({ type: THINKING }), (sent) =>
              Effect.asVoid(Queue.offer(told, sent)),
            ),
          beside: Effect.never,
        });

      const held = yield* Effect.gen(function* () {
        const holder = yield* Effect.forkChild(
          holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
        );

        yield* session.say(SPOKEN);
        assert.equal(yield* Queue.take(told), true);

        const taken = yield* claimVoiceCallLease(call.id, 2, new Date(0));
        assert.equal(Option.isSome(taken), true);

        yield* session.say(SPOKEN);
        assert.equal(yield* Queue.take(told), false);

        return yield* Fiber.join(holder);
      }).pipe(Effect.provide(world(session, leases)));

      assert.equal(held, VOICE_CALL_HELD.STALE);
      assert.deepEqual(session.sent, [THINKING]);
      assert.equal(Option.isSome(yield* readVoiceCall(callerId, call.id)), true);
    }),
  );

  it.effect(
    "a lease that cannot publish the next one closes the session, and the close ends the call with its seconds",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const session = fakeLiveSession(709);
        const leases = yield* recordingLeases(false);
        const { heard, observe } = yield* hearing;

        const held = yield* Effect.gen(function* () {
          const holder = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
          );

          yield* session.say(SPOKEN);
          yield* nextHeard(heard, 1);
          yield* TestClock.adjust(VOICE_CALL_LEASE.HAND_OVER_AFTER);

          return yield* Fiber.join(holder);
        }).pipe(Effect.provide(world(session, leases)));

        assert.equal(held, VOICE_CALL_HELD.ENDED);
        assert.deepEqual(session.sent, [LIVE_SIDEBAND_EVENT.CLOSE]);
        assert.equal(Option.isNone(yield* readVoiceCall(callerId, call.id)), true);
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 709 }]);
      }),
  );

  it.effect(
    "a lease whose close goes unconfirmed leaves the call to a lease that took it meanwhile",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const session = fakeLiveSession(undefined);
        const leases = yield* recordingLeases(false);
        const { heard, observe } = yield* hearing;

        const held = yield* Effect.gen(function* () {
          const holder = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
          );

          yield* session.say(SPOKEN);
          yield* nextHeard(heard, 1);
          yield* TestClock.adjust(VOICE_CALL_LEASE.HAND_OVER_AFTER);
          yield* Deferred.await(session.askedToClose);

          const taken = yield* claimVoiceCallLease(call.id, 2, new Date(0));
          assert.equal(Option.isSome(taken), true);
          yield* TestClock.adjust(VOICE_CALL_LEASE.CLOSE_WAIT);

          return yield* Fiber.join(holder);
        }).pipe(Effect.provide(world(session, leases)));

        assert.equal(held, VOICE_CALL_HELD.STALE);
        assert.equal(Option.isSome(yield* readVoiceCall(callerId, call.id)), true);
      }),
  );

  it.effect(
    "a lease delivered again after its holders crashed, however many times, takes the call back, and a stale one takes nothing",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const session = fakeLiveSession(10);
        const leases = yield* recordingLeases(true);
        const { heard, observe } = yield* hearing;
        const lease = { callId: call.id, callerId, epoch: 1 };

        yield* Effect.gen(function* () {
          const crashed = yield* Effect.forkChild(
            holdVoiceCall({ ...lease, delivery: 1 }, observe),
          );

          yield* session.say(SPOKEN);
          assert.deepEqual(
            (yield* nextHeard(heard, 1)).map((one) => one.epoch),
            [2],
          );
          yield* Fiber.interrupt(crashed);

          const again = yield* Effect.forkChild(holdVoiceCall({ ...lease, delivery: 2 }, observe));

          assert.deepEqual(
            (yield* nextHeard(heard, 1)).map((one) => one.epoch),
            [3],
          );

          const stale = yield* holdVoiceCall({ ...lease, delivery: 1 }, observe);
          assert.equal(stale, VOICE_CALL_HELD.STALE);

          yield* Fiber.interrupt(again);

          const third = yield* Effect.forkChild(holdVoiceCall({ ...lease, delivery: 2 }, observe));

          assert.deepEqual(
            (yield* nextHeard(heard, 1)).map((one) => one.epoch),
            [4],
          );
          yield* Fiber.interrupt(third);
        }).pipe(Effect.provide(world(session, leases)));

        const row = Option.getOrThrow(yield* readVoiceCall(callerId, call.id));
        assert.equal(row.leaseEpoch, 4);
      }),
  );

  it.effect(
    "a lease its session keeps refusing as unavailable ends the call once it has come often enough, with no seconds kept",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const leases = yield* recordingLeases(true);
        const { observe } = yield* hearing;
        const lease = { callId: call.id, callerId, epoch: 1 };

        const closedUnheard = Layer.mergeAll(
          Layer.succeed(HostedEnvironment, VOICE_CALLER_ENVIRONMENT),
          Layer.succeed(LiveSidebands, {
            attach: () => Effect.fail(new SidebandRefused({ status: 503 })),
          }),
          leases.layer,
          ANALYTICS.layer,
        );

        const earlier = yield* Effect.flip(
          holdVoiceCall(
            { ...lease, delivery: VOICE_CALL_LEASE.UNAVAILABLE_DELIVERIES - 1 },
            observe,
          ).pipe(Effect.provide(closedUnheard)),
        );

        assert.equal(earlier._tag, "SidebandUnattached");
        assert.equal(Option.isSome(yield* readVoiceCall(callerId, call.id)), true);

        const held = yield* holdVoiceCall(
          { ...lease, delivery: VOICE_CALL_LEASE.UNAVAILABLE_DELIVERIES },
          observe,
        ).pipe(Effect.provide(closedUnheard));

        assert.equal(held, VOICE_CALL_HELD.GONE);
        assert.equal(Option.isNone(yield* readVoiceCall(callerId, call.id)), true);
        assert.deepEqual(yield* metered(callerId), []);
        assert.deepEqual(countedCalls(callerId), []);
      }),
  );
});
