import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { readVoiceCall } from "@repo/database/models/voice-calls";
import { hostedUsage } from "@repo/database/schemas/usage";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Effect, Fiber, Layer, Option, Queue } from "effect";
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
import { LIVE_SIDEBAND_EVENT } from "./live-sideband.js";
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
  environment = VOICE_CALLER_ENVIRONMENT,
) =>
  Layer.mergeAll(
    Layer.succeed(HostedEnvironment, environment),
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
});
