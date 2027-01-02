import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { readAgentQueue } from "@repo/database/models/agent-queue-store";
import { readAgent } from "@repo/database/models/agent-store";
import { latestTurnOf } from "@repo/database/models/message-reads";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { messages, turns } from "@repo/database/schemas/storage";
import { hostedUsage } from "@repo/database/schemas/usage";
import { voiceCallTable } from "@repo/database/schemas/voice-call";
import { getTestDB, openRunningTurn } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AssistantMessageBuilder,
  RUN_EVENT,
  RUN_STATUS,
  TOOL_CALL_SETTLEMENT,
} from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS } from "@repo/wire";
import { HTTP_STATUS, jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Option,
  Queue,
  Redacted,
  Result,
  Stream,
} from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { HostedEnvironment } from "../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_VOICE_CALL_DURATION,
} from "../events/server-events.js";
import { fakeAgentSessions } from "../testing/agents-app-support.js";
import { githubReaching } from "../testing/github-app-fake.js";
import { recordingHarness, scriptedHarnessLayer } from "../testing/native-harness-fake.js";
import {
  fakeLiveSession,
  openVoiceCall,
  VESPIN_VOICE_KEY,
  VOICE_CALLER_ENVIRONMENT,
} from "../testing/voice-callers.js";
import { LIVE_SIDEBAND_EVENT } from "./live-sideband.js";
import { SIDEBAND_REATTACH, VOICE_CALL_LIMIT } from "./voice-call-bounds.js";
import { voiceCallDelegations } from "./voice-call-delegations.js";
import { holdVoiceCall, type VoiceCallObserver } from "./voice-call-hold.js";

const ANALYTICS = recordingProductAnalytics();

const KEY = Redacted.make(VESPIN_VOICE_KEY);

const SPOKEN = "session.input_transcript.delta";

const MUTED = "session.input_audio.muted";

const UNMUTED = "session.input_audio.unmuted";

const VOICED = "session.output_transcript.delta";

const DELEGATED = "session.delegation.created";

const hearing = Effect.map(Queue.unbounded<string>(), (heard) => {
  const observe: VoiceCallObserver<never> = (_holder, events) =>
    Stream.runForEach(events, (event) => Queue.offer(heard, event.eventId));

  return { heard, observe };
});

const standingCalls = (callId: string) =>
  Effect.flatMap(Database, (db) =>
    db.select({ id: voiceCallTable.id }).from(voiceCallTable).where(eq(voiceCallTable.id, callId)),
  );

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
      .select({
        clientId: messages.clientId,
        role: messages.role,
        parts: messages.parts,
        metadata: messages.metadata,
      })
      .from(messages)
      .where(eq(messages.userId, userId)),
  );

const countedCalls = (callerId: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === callerId && event.name === SERVER_EVENT.VOICE_CALL)
    .map((event) => ({ workspaceId: event.workspaceId, ...event.properties }));

const world = (session: ReturnType<typeof fakeLiveSession>) =>
  Layer.mergeAll(
    Layer.succeed(HostedEnvironment, VOICE_CALLER_ENVIRONMENT),
    session.layer,
    ANALYTICS.layer,
  );

const SUITE = Layer.mergeAll(getTestDB(), githubReaching([]).layer, memorySandbox().layer);

it.layer(SUITE)("a voice call held by one function", (it) => {
  it.effect(
    "a sideband that drops is attached again, what OpenAI replays is heard once, a send waits for it, and the close keeps the seconds once",
    () =>
      Effect.gen(function* () {
        const { call, callerId, workspaceId } = yield* openVoiceCall;
        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(undefined, told);
        const heard = yield* Queue.unbounded<string>();
        const speak = yield* Queue.unbounded<void>();

        const observe: VoiceCallObserver<never> = (holder, events) =>
          Effect.raceFirst(
            Stream.runForEach(events, (event) => Queue.offer(heard, event.eventId)),
            Effect.forever(
              Effect.andThen(
                Queue.take(speak),
                holder.send({
                  type: LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
                  delegation_id: null,
                  content: "Done.",
                }),
              ),
            ),
          );

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, observe));

          const first = yield* session.say(SPOKEN);
          assert.equal(yield* Queue.take(heard), first);
          const second = yield* session.say(SPOKEN);
          assert.equal(yield* Queue.take(heard), second);

          session.refusals.push(HTTP_STATUS.TOO_MANY_REQUESTS);
          yield* session.drop;
          yield* TestClock.adjust(Duration.millis(500));
          yield* Queue.offer(speak, undefined);
          yield* TestClock.adjust(Duration.millis(100));
          assert.deepEqual(session.sent, []);

          yield* TestClock.adjust(Duration.times(SIDEBAND_REATTACH.AGAIN, 2));
          yield* Queue.take(told);
          assert.deepEqual(session.sent, [LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND]);

          const third = yield* session.say(SPOKEN);
          assert.equal(yield* Queue.take(heard), third);
          yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 754.5 } });
          yield* Fiber.join(holding);
        }).pipe(Effect.provide(world(session)));

        assert.deepEqual(yield* standingCalls(call.id), []);
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 754.5 }]);
        assert.deepEqual(countedCalls(callerId), [
          {
            workspaceId,
            duration: SERVER_VOICE_CALL_DURATION.UNDER_15M,
            harness: RUNNER_HARNESS.CLAUDE_CODE,
          },
        ]);
        expect(session.attachedWith).toEqual([
          VESPIN_VOICE_KEY,
          VESPIN_VOICE_KEY,
          VESPIN_VOICE_KEY,
        ]);
      }),
  );

  it.effect("a call whose session OpenAI says is gone is let go with no seconds kept", () =>
    Effect.gen(function* () {
      const { call, callerId } = yield* openVoiceCall;
      const session = fakeLiveSession(undefined);
      session.refusals.push(HTTP_STATUS.NOT_FOUND);
      const { observe } = yield* hearing;

      yield* holdVoiceCall(call, KEY, observe).pipe(Effect.provide(world(session)));

      expect(session.attachedWith).toHaveLength(1);
      expect(yield* standingCalls(call.id)).toEqual([]);
      expect(yield* metered(callerId)).toEqual([]);
    }),
  );

  it.effect("what was heard just before the close is carried out before the call ends", () =>
    Effect.gen(function* () {
      const { call } = yield* openVoiceCall;
      const session = fakeLiveSession(undefined);
      const carried: string[] = [];
      const taken = yield* Queue.unbounded<void>();

      const observe: VoiceCallObserver<never> = (holder, events) =>
        Stream.runForEach(events, (event) =>
          Effect.gen(function* () {
            yield* Queue.offer(taken, undefined);
            yield* Effect.sleep(Duration.seconds(1));
            yield* holder.send({ type: LIVE_SIDEBAND_EVENT.CLOSE });
            carried.push(event.eventId);
          }),
        );

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, observe));
        const first = yield* session.say(SPOKEN);
        yield* Queue.take(taken);
        const second = yield* session.say(SPOKEN);
        yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 3 } });
        yield* TestClock.adjust(Duration.seconds(3));
        yield* Fiber.join(holding);

        expect(carried).toEqual([first, second]);
      }).pipe(Effect.provide(world(session)));
    }),
  );

  it.effect(
    "a call due to end while its sideband is down is closed once it is attached again",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const session = fakeLiveSession(330);
        const { heard, observe } = yield* hearing;

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, observe));
          yield* session.say(SPOKEN);
          yield* Queue.take(heard);
          yield* TestClock.adjust(Duration.subtract(VOICE_CALL_LIMIT.IDLE, Duration.seconds(1)));
          session.refusals.push(...Array.from({ length: 15 }, () => HTTP_STATUS.TOO_MANY_REQUESTS));
          yield* session.drop;
          yield* TestClock.adjust(Duration.seconds(40));
          yield* Fiber.join(holding);
        }).pipe(Effect.provide(world(session)));

        expect(session.sent).toEqual([LIVE_SIDEBAND_EVENT.CLOSE]);
        expect(yield* metered(callerId)).toEqual([{ voiceSeconds: 330 }]);
      }),
  );

  it.effect("a call at its longest whose sideband stays down ends before its function does", () =>
    Effect.gen(function* () {
      const { call } = yield* openVoiceCall;
      const session = fakeLiveSession(undefined);
      const { heard, observe } = yield* hearing;

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, observe));

        const target = Duration.toMillis(
          Duration.subtract(VOICE_CALL_LIMIT.LONGEST, Duration.seconds(1)),
        );

        const step = Duration.toMillis(Duration.minutes(4));

        for (let elapsed = 0; elapsed < target; elapsed += step) {
          yield* session.say(SPOKEN);
          yield* Queue.take(heard);
          yield* TestClock.adjust(Duration.millis(Math.min(step, target - elapsed)));
        }

        session.refusals.push(...Array.from({ length: 60 }, () => HTTP_STATUS.TOO_MANY_REQUESTS));
        yield* session.drop;
        yield* TestClock.adjust(Duration.sum(Duration.seconds(1), VOICE_CALL_LIMIT.CLOSE_WITHIN));
        yield* Fiber.join(holding);
      }).pipe(Effect.provide(world(session)));

      expect(yield* standingCalls(call.id)).toEqual([]);
    }),
  );

  it.effect("a call whose delegation loop fails is closed rather than left unheard", () =>
    Effect.gen(function* () {
      const { call, callerId } = yield* openVoiceCall;
      const session = fakeLiveSession(12);

      yield* holdVoiceCall(call, KEY, () => Effect.die("the loop broke")).pipe(
        Effect.provide(world(session)),
      );

      expect(session.sent).toEqual([LIVE_SIDEBAND_EVENT.CLOSE]);
      expect(yield* metered(callerId)).toEqual([{ voiceSeconds: 12 }]);
    }),
  );

  it.effect(
    "five minutes without speech close the call, and speech in between starts the five minutes again",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const session = fakeLiveSession(420);
        const { heard, observe } = yield* hearing;

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, observe));

          yield* session.say(SPOKEN);
          yield* Queue.take(heard);
          yield* TestClock.adjust(Duration.minutes(3));
          yield* session.say(SPOKEN);
          yield* Queue.take(heard);
          yield* TestClock.adjust(Duration.seconds(135));
          assert.deepEqual(session.sent, []);

          yield* session.say(SPOKEN);
          yield* session.say(MUTED);
          yield* session.say(UNMUTED);
          yield* Effect.replicateEffect(Queue.take(heard), 3);
          yield* TestClock.adjust(VOICE_CALL_LIMIT.IDLE);
          yield* Fiber.join(holding);
        }).pipe(Effect.provide(world(session)));

        assert.deepEqual(session.sent, [LIVE_SIDEBAND_EVENT.CLOSE]);
        assert.deepEqual(yield* standingCalls(call.id), []);
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 420 }]);
      }),
  );

  it.effect(
    "a quiet call stays open while the agent works on what it was handed, and closes five minutes after the turn ends",
    () =>
      Effect.gen(function* () {
        const { call, callerId, agentId } = yield* openVoiceCall;
        const agent = Option.getOrThrow(yield* readAgent(callerId, agentId));
        const target = { userId: agent.userId, conversationId: agent.conversationId };
        const session = fakeLiveSession(900);
        const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));
        const harness = scriptedHarnessLayer(fakeAgentSessions().agentSessions);

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));

          yield* session.say(SPOKEN, { delta: "Run the tests.", start_ms: 0, end_ms: 900 });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_long", target: "client", type: "delegation" },
            offset_ms: 1_000,
          });

          const latest = latestTurnOf(target.userId, target.conversationId);

          const turn = yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), latest), {
            until: (read) => read !== undefined,
            times: 30,
          });

          assert.ok(turn);
          yield* Effect.replicateEffect(Effect.andThen(TestClock.adjust("1 second"), latest), 5);
          yield* TestClock.adjust(Duration.times(VOICE_CALL_LIMIT.IDLE, 2));
          assert.deepEqual(session.sent, []);

          const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

          const line = (yield* storedOf(callerId)).find((row) =>
            JSON.stringify(row.metadata).includes("item_long"),
          );

          assert.ok(line);
          yield* writer.takeAwaitingLine(target, { clientId: line.clientId, turnId: turn.id });
          const endedAt = yield* Clock.currentTimeMillis;

          const ended = yield* writer.consume(target, {
            conversationId: sessionKey(agent.conversationId),
            turnId: turn.id,
            kind: RUN_EVENT.TURN_ENDED,
            sequence: 1,
            status: RUN_STATUS.SUCCEEDED,
            responseIds: [],
            at: endedAt,
          });

          assert.ok(Result.isSuccess(ended));
          yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), latest), {
            until: () => session.sent.includes(LIVE_SIDEBAND_EVENT.CLOSE),
            times: 330,
          });

          const quietFor = (yield* Clock.currentTimeMillis) - endedAt;
          expect(quietFor).toBeGreaterThanOrEqual(Duration.toMillis(VOICE_CALL_LIMIT.IDLE));
          assert.deepEqual(session.sent, [
            LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
            LIVE_SIDEBAND_EVENT.CLOSE,
          ]);
          yield* Fiber.join(holding);
        }).pipe(Effect.provide(Layer.mergeAll(world(session), titles.layer, harness)));

        assert.deepEqual(session.sent, [
          LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
          LIVE_SIDEBAND_EVENT.CLOSE,
        ]);
      }),
  );

  it.effect("a quiet call whose agent's turn is paused closes after five minutes", () =>
    Effect.gen(function* () {
      const { call, callerId, agentId } = yield* openVoiceCall;
      const agent = Option.getOrThrow(yield* readAgent(callerId, agentId));
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      const turnId = yield* openRunningTurn(target, [{ member: callerId }]);
      const db = yield* Database;
      yield* db.update(turns).set({ status: TURN_STATUS.PAUSED }).where(eq(turns.id, turnId));
      const session = fakeLiveSession(300);

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));
        const latest = latestTurnOf(target.userId, target.conversationId);

        yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), latest), {
          until: () => session.sent.length > 0,
          times: 330,
        });
        assert.deepEqual(session.sent, [LIVE_SIDEBAND_EVENT.CLOSE]);
        yield* Fiber.join(holding);
      }).pipe(Effect.provide(world(session)));
    }),
  );

  it.effect("a quiet call stays open while an older turn runs past a newer one that settled", () =>
    Effect.gen(function* () {
      const { call, callerId, agentId } = yield* openVoiceCall;
      const agent = Option.getOrThrow(yield* readAgent(callerId, agentId));
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      const older = yield* openRunningTurn(target, [{ member: callerId }]);
      const newer = yield* openRunningTurn(target, [{ member: callerId }]);
      const db = yield* Database;
      yield* db.update(turns).set({ status: TURN_STATUS.SETTLED }).where(eq(turns.id, newer));
      const session = fakeLiveSession(600);

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));
        const latest = latestTurnOf(target.userId, target.conversationId);

        yield* Effect.replicateEffect(Effect.andThen(TestClock.adjust("1 second"), latest), 330);
        assert.deepEqual(session.sent, []);

        yield* db.update(turns).set({ status: TURN_STATUS.SETTLED }).where(eq(turns.id, older));
        yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), latest), {
          until: () => session.sent.length > 0,
          times: 330,
        });
        assert.deepEqual(session.sent, [LIVE_SIDEBAND_EVENT.CLOSE]);
        yield* Fiber.join(holding);
      }).pipe(Effect.provide(world(session)));
    }),
  );

  it.effect("a call whose agent never ends still closes at its longest", () =>
    Effect.gen(function* () {
      const { call } = yield* openVoiceCall;
      const session = fakeLiveSession(1_750);
      const working = yield* Deferred.make<void>();

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(
          holdVoiceCall(call, KEY, (holder, events) =>
            holder
              .agentWorking(true)
              .pipe(
                Effect.andThen(Deferred.succeed(working, undefined)),
                Effect.andThen(Stream.runDrain(events)),
              ),
          ),
        );

        yield* Deferred.await(working);

        yield* TestClock.adjust(VOICE_CALL_LIMIT.LONGEST);
        yield* Fiber.join(holding);
      }).pipe(Effect.provide(world(session)));

      assert.deepEqual(session.sent, [
        LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
        LIVE_SIDEBAND_EVENT.CLOSE,
      ]);
    }),
  );

  it.effect(
    "a call is told once, two minutes ahead, that it ends, and closes in time for its function to finish",
    () =>
      Effect.gen(function* () {
        const { call, callerId } = yield* openVoiceCall;
        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(750, told);
        const { heard, observe } = yield* hearing;

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, observe));

          const warnAt = Duration.toMillis(
            Duration.subtract(VOICE_CALL_LIMIT.LONGEST, VOICE_CALL_LIMIT.WARN_AHEAD),
          );

          const step = Duration.toMillis(Duration.minutes(4));

          for (let elapsed = 0; elapsed < warnAt; elapsed += step) {
            yield* session.say(SPOKEN);
            yield* Queue.take(heard);
            yield* TestClock.adjust(Duration.millis(Math.min(step, warnAt - elapsed)));
          }

          assert.deepEqual(yield* Queue.take(told), {
            type: LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
            delegation_id: null,
            content: VOICE_CALL_LIMIT.WARNING,
          });

          yield* session.say(VOICED);
          yield* Queue.take(heard);
          yield* TestClock.adjust(VOICE_CALL_LIMIT.WARN_AHEAD);
          yield* Fiber.join(holding);
        }).pipe(Effect.provide(world(session)));

        assert.deepEqual(session.sent, [
          LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
          LIVE_SIDEBAND_EVENT.CLOSE,
        ]);
        expect(
          Duration.toSeconds(
            Duration.sum(
              VOICE_CALL_LIMIT.LONGEST,
              Duration.sum(VOICE_CALL_LIMIT.CLOSE_WITHIN, VOICE_CALL_LIMIT.DRAIN_WAIT),
            ),
          ),
        ).toBeLessThan(Duration.toSeconds(VOICE_CALL_LIMIT.FUNCTION));
        assert.deepEqual(yield* metered(callerId), [{ voiceSeconds: 750 }]);
      }),
  );

  it.effect(
    "a handoff made while the developer is silent reaches no agent, and the developer's next words do",
    () =>
      Effect.gen(function* () {
        const { call, callerId, agentId } = yield* openVoiceCall;
        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(30, told);
        const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));

          yield* session.say(VOICED, { delta: "Still checking.", start_ms: 0, end_ms: 900 });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_silent", target: "client", type: "delegation" },
            offset_ms: 1_000,
          });
          expect(yield* Queue.take(told)).toMatchObject({
            type: "session.thinking.append",
            delegation_id: "item_silent",
          });

          yield* session.say(SPOKEN, { delta: "Run the tests.", start_ms: 2_000, end_ms: 2_900 });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_spoken", target: "client", type: "delegation" },
            offset_ms: 3_000,
          });
          yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), storedOf(callerId)), {
            until: (rows) => JSON.stringify(rows).includes("item_spoken"),
            times: 30,
          });
          yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 30 } });

          yield* Fiber.join(holding);
        }).pipe(Effect.provide(Layer.mergeAll(world(session), titles.layer)));

        const asked = (yield* storedOf(callerId)).filter((row) => row.role === "user");

        expect(asked.map((row) => row.parts)).toEqual([
          [expect.objectContaining({ text: "Run the tests." })],
        ]);
        expect(
          Option.match(yield* readAgentQueue(callerId, agentId), {
            onNone: () => [],
            onSome: (queue) => queue.messages,
          }),
        ).toEqual([]);
      }),
  );

  it.effect.each([
    { ends: "succeeded", status: RUN_STATUS.SUCCEEDED, says: true, told: "Thursday is free." },
    {
      ends: "failed after some words",
      status: RUN_STATUS.FAILED,
      says: true,
      told: expect.stringContaining("failed before it answered"),
    },
    {
      ends: "stopped after some words",
      status: RUN_STATUS.CANCELED,
      says: true,
      told: expect.stringContaining("was stopped before it answered"),
    },
    {
      ends: "succeeded without a word",
      status: RUN_STATUS.SUCCEEDED,
      says: false,
      told: expect.stringContaining("there is no reply to read out"),
    },
  ])(
    "a request made while the agent works is steered into its turn, and is answered once that turn $ends",
    ({ status, says, told: content }) =>
      Effect.gen(function* () {
        const { call, callerId, agentId } = yield* openVoiceCall;
        const agent = Option.getOrThrow(yield* readAgent(callerId, agentId));
        const target = { userId: agent.userId, conversationId: agent.conversationId };
        const turnId = yield* openRunningTurn(target, [{ member: callerId }]);
        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(30, told);
        const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));
        const harness = recordingHarness();

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));

          yield* session.say(SPOKEN, { delta: "Thursday instead.", start_ms: 0, end_ms: 900 });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_mid_work", target: "client", type: "delegation" },
            offset_ms: 1_000,
          });
          yield* Effect.repeat(Effect.andThen(TestClock.adjust("10 millis"), storedOf(callerId)), {
            until: (rows) => JSON.stringify(rows).includes("item_mid_work"),
          });

          expect(
            Option.match(yield* readAgentQueue(callerId, agentId), {
              onNone: () => [],
              onSome: (queue) => queue.messages,
            }),
          ).toEqual([]);

          const [line] = (yield* storedOf(callerId)).filter((row) =>
            JSON.stringify(row.metadata).includes("item_mid_work"),
          );

          assert.ok(line);
          const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
          yield* writer.takeAwaitingLine(target, { clientId: line.clientId, turnId });
          const answer = new AssistantMessageBuilder();
          answer.stepStart();

          if (says) answer.text("Thursday is free.");
          yield* writer.consume(target, {
            conversationId: sessionKey(agent.conversationId),
            turnId,
            kind: RUN_EVENT.MESSAGE_COMPLETED,
            sequence: 1,
            message: answer.finish(turnId),
          });
          yield* TestClock.adjust("30 seconds");
          expect(session.sent).toEqual([]);

          yield* writer.consume(target, {
            conversationId: sessionKey(agent.conversationId),
            turnId,
            kind: RUN_EVENT.TURN_ENDED,
            sequence: 2,
            status,
            responseIds: [],
            at: yield* Clock.currentTimeMillis,
          });
          yield* TestClock.adjust("30 seconds");

          expect(yield* Queue.take(told)).toEqual({
            type: "session.commentary.append",
            delegation_id: "item_mid_work",
            content,
          });
          yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 30 } });

          yield* Fiber.join(holding);
        }).pipe(Effect.provide(Layer.mergeAll(world(session), titles.layer, harness.layer)));

        expect(harness.heard).toHaveLength(1);
      }),
  );

  it.effect("each new step of a delegated turn is told once, quietly, on its delegation", () =>
    Effect.gen(function* () {
      const { call, callerId, agentId } = yield* openVoiceCall;
      const agent = Option.getOrThrow(yield* readAgent(callerId, agentId));
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      const turnId = yield* openRunningTurn(target, [{ member: callerId }]);
      const told = yield* Queue.unbounded<{ readonly type: string }>();
      const session = fakeLiveSession(30, told);
      const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      const event = { conversationId: sessionKey(agent.conversationId), turnId };

      const started = (
        sequence: number,
        callId: string,
        input: { readonly command: string; readonly description?: string },
      ) =>
        writer.consume(target, {
          ...event,
          kind: RUN_EVENT.TOOL_CALL_STARTED,
          sequence,
          callId,
          name: AGENT_TOOL.BASH,
          input,
        });

      const progress = (step: string) => ({
        type: "session.thinking.append",
        delegation_id: "item_steps",
        content: `The agent is still working on this request. Latest step: ${step}`,
      });

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));

        yield* writer.consume(target, {
          ...event,
          kind: RUN_EVENT.STEP_STARTED,
          sequence: 1,
          step: 1,
        });
        yield* started(2, "call_before", { command: "git status" });
        yield* session.say(SPOKEN, { delta: "Run the tests.", start_ms: 0, end_ms: 900 });
        yield* session.say(DELEGATED, {
          delegation: { id: "item_steps", target: "client", type: "delegation" },
          offset_ms: 1_000,
        });
        yield* Effect.repeat(Effect.andThen(TestClock.adjust("10 millis"), storedOf(callerId)), {
          until: (rows) => JSON.stringify(rows).includes("item_steps"),
        });

        const [line] = (yield* storedOf(callerId)).filter((row) =>
          JSON.stringify(row.metadata).includes("item_steps"),
        );

        assert.ok(line);
        yield* writer.takeAwaitingLine(target, { clientId: line.clientId, turnId });
        yield* TestClock.adjust("30 seconds");
        expect(session.sent).toEqual([]);

        yield* started(3, "call_tests", {
          command: "PGPASSWORD=hunter2 pnpm test",
          description: "Run the tests",
        });
        yield* TestClock.adjust("30 seconds");
        expect(yield* Queue.take(told)).toEqual(progress("Run the tests (running)"));

        yield* writer.consume(target, {
          ...event,
          kind: RUN_EVENT.TEXT_DRAFTED,
          sequence: 4,
          step: 1,
          text: "The tests are running.",
        });
        yield* TestClock.adjust("30 seconds");
        expect(session.sent).toHaveLength(1);

        yield* writer.consume(target, {
          ...event,
          kind: RUN_EVENT.TOOL_CALL_SETTLED,
          sequence: 5,
          callId: "call_tests",
          name: AGENT_TOOL.BASH,
          settlement: { state: TOOL_CALL_SETTLEMENT.OUTPUT_AVAILABLE, output: "passed" },
        });
        yield* TestClock.adjust("30 seconds");
        expect(yield* Queue.take(told)).toEqual(progress("Run the tests"));

        yield* started(6, "call_bare", { command: "mysql --password=hunter2" });
        yield* TestClock.adjust("30 seconds");
        expect(yield* Queue.take(told)).toEqual(
          progress(`Used the ${AGENT_TOOL.BASH} tool (running)`),
        );
        expect(session.sent).toHaveLength(3);
        yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 30 } });

        yield* Fiber.join(holding);
      }).pipe(
        Effect.provide(Layer.mergeAll(world(session), titles.layer, recordingHarness().layer)),
      );
    }),
  );

  it.effect("a turn queued on the call that ends before it is followed is still told", () =>
    Effect.gen(function* () {
      const { call, callerId, agentId } = yield* openVoiceCall;
      const agent = Option.getOrThrow(yield* readAgent(callerId, agentId));
      const target = { userId: agent.userId, conversationId: agent.conversationId };
      const turnId = yield* openRunningTurn(target, [{ member: callerId }]);
      yield* Database.use((db) =>
        db.update(turns).set({ queuedAt: call.startedAt }).where(eq(turns.id, turnId)),
      );
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      const answer = new AssistantMessageBuilder();
      answer.stepStart();
      answer.text("The typed question is answered.");
      const event = { conversationId: sessionKey(agent.conversationId), turnId };
      yield* writer.consume(target, {
        ...event,
        kind: RUN_EVENT.MESSAGE_COMPLETED,
        sequence: 1,
        message: answer.finish(turnId),
      });
      yield* writer.consume(target, {
        ...event,
        kind: RUN_EVENT.TURN_ENDED,
        sequence: 2,
        status: RUN_STATUS.SUCCEEDED,
        responseIds: [],
        at: yield* Clock.currentTimeMillis,
      });
      const told = yield* Queue.unbounded<{ readonly type: string }>();
      const session = fakeLiveSession(30, told);
      const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));

      yield* Effect.gen(function* () {
        const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));

        expect(yield* Queue.take(told)).toEqual({
          type: "session.commentary.append",
          delegation_id: null,
          content: "The typed question is answered.",
        });
        yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 30 } });

        yield* Fiber.join(holding);
      }).pipe(Effect.provide(Layer.mergeAll(world(session), titles.layer)));
    }),
  );

  it.effect(
    "a request the agent refuses is told to the caller rather than dropped in silence",
    () =>
      Effect.gen(function* () {
        const { call, agentId } = yield* openVoiceCall;
        const db = yield* Database;
        yield* db
          .update(agentTable)
          .set({ archivedAt: new Date(0) })
          .where(eq(agentTable.id, agentId));

        const told = yield* Queue.unbounded<{ readonly type: string }>();
        const session = fakeLiveSession(30, told);
        const titles = recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.UNAUTHORIZED));

        yield* Effect.gen(function* () {
          const holding = yield* Effect.forkChild(holdVoiceCall(call, KEY, voiceCallDelegations));

          yield* session.say(SPOKEN, { delta: "Run the tests.", start_ms: 0, end_ms: 900 });
          yield* session.say(DELEGATED, {
            delegation: { id: "item_refused", target: "client", type: "delegation" },
            offset_ms: 1_000,
          });

          expect(yield* Queue.take(told)).toEqual({
            type: "session.commentary.append",
            delegation_id: "item_refused",
            content: expect.stringContaining("could not be handed to the agent"),
          });
          yield* session.say(LIVE_SIDEBAND_EVENT.CLOSED, { usage: { seconds: 30 } });

          yield* Fiber.join(holding);
        }).pipe(Effect.provide(Layer.mergeAll(world(session), titles.layer)));
      }),
  );
});
