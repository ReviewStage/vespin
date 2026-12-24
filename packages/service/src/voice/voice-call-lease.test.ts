import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { readAgentQueue } from "@repo/database/models/agent-queue-store";
import { readVoiceCall } from "@repo/database/models/voice-calls";
import { messages } from "@repo/database/schemas/storage";
import { hostedUsage } from "@repo/database/schemas/usage";
import { voiceCallTable } from "@repo/database/schemas/voice-call";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Deferred, Duration, Effect, Fiber, Layer, Option, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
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
  VESPIN_VOICE_KEY,
  VOICE_CALLER_ENVIRONMENT,
} from "../testing/voice-callers.js";
import { LIVE_SIDEBAND_EVENT, liveEventsOf } from "./live-sideband.js";
import { VOICE_CALL_LEASE, VOICE_CALL_LIMIT } from "./voice-call-bounds.js";
import { voiceCallDelegations } from "./voice-call-delegations.js";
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

const MUTED = "session.input_audio.muted";

const UNMUTED = "session.input_audio.unmuted";

const VOICED = "session.output_transcript.delta";

const DELEGATED = "session.delegation.created";

const VIDEO_DELTA = "session.delegation.video.delta";

const SCREEN_PIXELS = "c2NyZWVuLXBpeGVscy1vZi1hLW1lbWJlcnMtd2luZG93";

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

const storedOf = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ role: messages.role, parts: messages.parts, metadata: messages.metadata })
      .from(messages)
      .where(eq(messages.userId, userId)),
  );

const countedCalls = (callerId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === callerId && event.name === SERVER_EVENT.VOICE_CALL)
    .map((event) => ({ workspaceId: event.workspaceId, ...event.properties }));

const world = (
  session: ReturnType<typeof fakeLiveSession>,
  leases: { readonly layer: Layer.Layer<never> },
  environment = VOICE_CALLER_ENVIRONMENT,
) =>
  Layer.mergeAll(
    Layer.succeed(HostedEnvironment, environment),
    session.layer,
    leases.layer,
    ANALYTICS.layer,
  );

const startedNow = (callId: string, ago: Duration.Duration = Duration.zero) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const now = yield* Clock.currentTimeMillis;
    yield* db
      .update(voiceCallTable)
      .set({ startedAt: new Date(now - Duration.toMillis(ago)) })
      .where(eq(voiceCallTable.id, callId));

    return now;
  });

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
        expect(session.attachedWith).toEqual([VESPIN_VOICE_KEY, VESPIN_VOICE_KEY]);
      }),
  );

  it.effect(
    "with no Vespin voice key set, a lease never attaches on the caller's own key and lets the call go",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const session = fakeLiveSession(undefined);
        const leases = yield* recordingLeases(true);
        const { observe } = yield* hearing;

        const held = yield* holdVoiceCall(
          { callId: call.id, callerId, epoch: 1, delivery: 1 },
          observe,
        ).pipe(
          Effect.provide(
            world(session, leases, { ...VOICE_CALLER_ENVIRONMENT, voiceOpenAiApiKey: undefined }),
          ),
        );

        expect(held).toBe(VOICE_CALL_HELD.GONE);
        expect(session.attachedWith).toEqual([]);
        expect(Option.isNone(yield* readVoiceCall(callerId, call.id))).toBe(true);
      }),
  );

  it.effect(
    "five minutes on standby close the call, a resume in between starts the five minutes again, and the next lease keeps counting from the pause",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        yield* startedNow(call.id);
        const session = fakeLiveSession(420);
        const leases = yield* recordingLeases(true);
        const { heard, observe } = yield* hearing;

        yield* Effect.gen(function* () {
          const first = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
          );

          yield* session.say(LIVE_SIDEBAND_EVENT.PAUSED);
          yield* nextHeard(heard, 1);
          yield* TestClock.adjust(Duration.minutes(4));
          yield* session.say(LIVE_SIDEBAND_EVENT.RESUMED);
          yield* nextHeard(heard, 1);
          yield* TestClock.adjust(Duration.minutes(6));
          assert.deepEqual(session.sent, []);

          yield* session.say(LIVE_SIDEBAND_EVENT.PAUSED);
          yield* session.say(MUTED);
          yield* session.say(UNMUTED);
          yield* nextHeard(heard, 3);

          yield* TestClock.adjust(
            Duration.subtract(VOICE_CALL_LEASE.HAND_OVER_AFTER, Duration.minutes(10)),
          );
          const next = yield* Queue.take(leases.published);
          assert.deepEqual(next, { callId: call.id, callerId, epoch: 2 });

          const second = yield* Effect.forkChild(holdVoiceCall({ ...next, delivery: 1 }, observe));
          yield* nextHeard(heard, LIVE_REPLAYED);

          yield* TestClock.adjust(
            Duration.subtract(VOICE_CALL_LEASE.LET_GO_AFTER, VOICE_CALL_LEASE.HAND_OVER_AFTER),
          );
          assert.equal(yield* Fiber.join(first), VOICE_CALL_HELD.HANDED_OVER);
          assert.deepEqual(session.sent, []);

          yield* TestClock.adjust(
            Duration.subtract(
              Duration.sum(Duration.minutes(10), VOICE_CALL_LIMIT.IDLE),
              VOICE_CALL_LEASE.LET_GO_AFTER,
            ),
          );
          assert.equal(yield* Fiber.join(second), VOICE_CALL_HELD.ENDED);
          assert.deepEqual(session.sent, [LIVE_SIDEBAND_EVENT.CLOSE]);
        }).pipe(Effect.provide(world(session, leases)));

        assert.equal(Option.isNone(yield* readVoiceCall(callerId, call.id)), true);
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 420 }]);
      }),
  );

  it.effect(
    "a caller who wakes after the handover is published, and then falls silent, is not hung up on by the next lease for the pause before",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        yield* startedNow(call.id, Duration.minutes(40));
        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(1200, told);
        const leases = yield* recordingLeases(true);
        const { heard, observe } = yield* hearing;

        yield* Effect.gen(function* () {
          const first = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
          );

          yield* TestClock.adjust(Duration.minutes(10));
          yield* session.say(LIVE_SIDEBAND_EVENT.PAUSED);
          yield* nextHeard(heard, 1);

          yield* TestClock.adjust(
            Duration.subtract(VOICE_CALL_LEASE.HAND_OVER_AFTER, Duration.minutes(10)),
          );
          const next = yield* Queue.take(leases.published);

          yield* session.say(LIVE_SIDEBAND_EVENT.RESUMED);
          yield* session.say(MUTED);
          yield* session.say(UNMUTED);
          yield* nextHeard(heard, 3);

          const second = yield* Effect.forkChild(holdVoiceCall({ ...next, delivery: 1 }, observe));
          yield* nextHeard(heard, LIVE_REPLAYED);

          yield* TestClock.adjust(
            Duration.subtract(VOICE_CALL_LEASE.LET_GO_AFTER, VOICE_CALL_LEASE.HAND_OVER_AFTER),
          );
          assert.equal(yield* Fiber.join(first), VOICE_CALL_HELD.HANDED_OVER);

          yield* TestClock.adjust(
            Duration.subtract(
              Duration.sum(Duration.minutes(10), VOICE_CALL_LIMIT.IDLE),
              VOICE_CALL_LEASE.LET_GO_AFTER,
            ),
          );
          yield* TestClock.adjust(Duration.minutes(3));
          assert.equal((yield* Queue.take(told)).type, LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND);

          yield* TestClock.adjust(VOICE_CALL_LIMIT.WARN_AHEAD);
          assert.equal(yield* Fiber.join(second), VOICE_CALL_HELD.ENDED);
          assert.deepEqual(session.sent, [
            LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
            LIVE_SIDEBAND_EVENT.CLOSE,
          ]);
        }).pipe(Effect.provide(world(session, leases)));

        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 1200 }]);
      }),
  );

  it.effect(
    "a call is told once, two minutes ahead, that it ends, and closes sixty minutes after it started, across a handover",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        yield* startedNow(call.id);
        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(3600, told);
        const leases = yield* recordingLeases(true);
        const { heard, observe } = yield* hearing;
        const warnAt = Duration.subtract(VOICE_CALL_LIMIT.LONGEST, VOICE_CALL_LIMIT.WARN_AHEAD);
        const firstFrom = Duration.subtract(warnAt, Duration.seconds(30));

        yield* TestClock.adjust(Duration.subtract(firstFrom, VOICE_CALL_LEASE.HAND_OVER_AFTER));

        yield* Effect.gen(function* () {
          const first = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, observe),
          );

          yield* session.say(SPOKEN);
          yield* session.say(SPOKEN);
          yield* nextHeard(heard, LIVE_REPLAYED);
          yield* TestClock.adjust(VOICE_CALL_LEASE.HAND_OVER_AFTER);
          const next = yield* Queue.take(leases.published);

          const second = yield* Effect.forkChild(holdVoiceCall({ ...next, delivery: 1 }, observe));
          yield* nextHeard(heard, LIVE_REPLAYED);

          yield* TestClock.adjust(Duration.seconds(30));
          assert.deepEqual(yield* Queue.take(told), {
            type: LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
            delegation_id: null,
            content: VOICE_CALL_LIMIT.WARNING,
          });

          yield* TestClock.adjust(VOICE_CALL_LIMIT.WARN_AHEAD);
          assert.equal(yield* Fiber.join(second), VOICE_CALL_HELD.ENDED);
          assert.notEqual(yield* Fiber.join(first), VOICE_CALL_HELD.ENDED);
          assert.deepEqual(session.sent, [
            LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
            LIVE_SIDEBAND_EVENT.CLOSE,
          ]);
        }).pipe(Effect.provide(world(session, leases)));

        assert.equal(Option.isNone(yield* readVoiceCall(callerId, call.id)), true);
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 3600 }]);
      }),
  );

  it.effect("the sideband drops a camera frame unread and keeps the events around it", () =>
    Effect.gen(function* () {
      const frames = [SPOKEN, VIDEO_DELTA, SPOKEN].map((type, index) => ({
        text: JSON.stringify({ type, event_id: `event_${index}`, delta: SCREEN_PIXELS }),
      }));

      const events = yield* Stream.runCollect(liveEventsOf(Stream.fromIterable(frames)));

      expect(Array.from(events, (event) => event.eventId)).toEqual(["event_0", "event_2"]);
    }),
  );

  it.effect(
    "a handoff the voice model makes from what it sees, with the developer silent, hands the agent its words, and words it says after a handoff go with the next",
    () =>
      Effect.gen(function* () {
        const { call, callerId, agentId } = yield* openVoiceCall;
        yield* startedNow(call.id);
        const session = fakeLiveSession(30);
        const leases = yield* recordingLeases(true);
        const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));
        const attached = Deferred.makeUnsafe<void>();
        const description = "Safari shows a red banner reading Card declined on the checkout page.";

        const listening: typeof voiceCallDelegations = (holder) =>
          voiceCallDelegations(holder).pipe(
            Effect.tap(() => Deferred.succeed(attached, undefined)),
          );

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(
            holdVoiceCall({ callId: call.id, callerId, epoch: 1, delivery: 1 }, listening),
          );

          yield* Deferred.await(attached);
          yield* session.say(VOICED, { delta: description, start_ms: 0, end_ms: 900 });
          yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), storedOf(callerId)), {
            until: (rows) => JSON.stringify(rows).includes("Card declined"),
            times: 30,
          });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_screen", target: "client", type: "delegation" },
            offset_ms: 1_000,
          });
          yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), storedOf(callerId)), {
            until: (rows) => rows.some((row) => JSON.stringify(row).includes("voice assistant")),
            times: 30,
          });
          yield* session.say(VOICED, {
            delta: " The total reads zero.",
            start_ms: 1_100,
            end_ms: 1_500,
          });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_total", target: "client", type: "delegation" },
            offset_ms: 1_600,
          });
          yield* Effect.repeat(
            Effect.andThen(TestClock.adjust("1 second"), readAgentQueue(callerId, agentId)),
            {
              until: (queue) => Option.isSome(queue) && queue.value.messages.length > 0,
              times: 30,
            },
          );
          yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 30 } });

          expect(yield* Fiber.join(holding)).toBe(VOICE_CALL_HELD.ENDED);
        }).pipe(Effect.provide(Layer.mergeAll(world(session, leases), titles.layer)));

        const stored = yield* storedOf(callerId);

        expect(stored).toContainEqual(
          expect.objectContaining({
            role: "user",
            parts: [
              expect.objectContaining({
                text: `The call's voice assistant said: ${description}`,
              }),
            ],
          }),
        );
        expect(session.sent).not.toContain("session.thinking.append");
        expect(
          Option.getOrThrow(yield* readAgentQueue(callerId, agentId)).messages.map(
            (message) => message.text,
          ),
        ).toEqual(["The call's voice assistant said: The total reads zero."]);
      }),
  );
});
