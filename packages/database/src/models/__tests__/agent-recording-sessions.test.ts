import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import {
  RECORDING_LIMITS,
  RECORDING_MARK_KIND,
  type RecordingMarkInput,
} from "@repo/features/recording-wire";
import { Duration, Effect, Option } from "effect";
import { Redis } from "../../core/redis.js";
import { testRedis } from "../../testing/redis.js";
import {
  appendRecordingMark,
  clearRecordingSession,
  startRecordingSession,
  takeRecordingSessionMarks,
} from "../agent-recording-sessions.js";

const STARTED = new Date("2026-12-31T12:00:00Z");

const after = (ms: number) => new Date(STARTED.getTime() + ms);

const STEP: RecordingMarkInput = {
  kind: RECORDING_MARK_KIND.STEP,
  text: "Click save",
  note: "Toast shown",
};

const chapter = (text: string): RecordingMarkInput => ({ kind: RECORDING_MARK_KIND.CHAPTER, text });

it.layer(testRedis)("a conversation's running recording", (it) => {
  it.effect("keeps its marks in order with their time in it, and gives them up once", () =>
    Effect.gen(function* () {
      const conversationId = randomUUID();
      expect(yield* appendRecordingMark(conversationId, STEP, STARTED)).toEqual(Option.none());

      yield* startRecordingSession(conversationId, "mac-1", STARTED);
      const first = yield* appendRecordingMark(conversationId, chapter("Sign in"), after(-5));
      const second = yield* appendRecordingMark(conversationId, STEP, after(1500));

      const marks = [
        { ...chapter("Sign in"), timeMs: 0 },
        { ...STEP, timeMs: 1500 },
      ];

      expect([first, second]).toEqual(marks.map(Option.some));
      expect(yield* takeRecordingSessionMarks(conversationId, "mac-1")).toEqual(marks);
      expect(yield* takeRecordingSessionMarks(conversationId, "mac-1")).toEqual([]);
      expect(yield* appendRecordingMark(conversationId, STEP, after(2000))).toEqual(Option.none());
    }),
  );

  it.effect("gives its marks to the machine that records, or to a stop that names none", () =>
    Effect.gen(function* () {
      const conversationId = randomUUID();
      yield* startRecordingSession(conversationId, "mac-1", STARTED);
      yield* appendRecordingMark(conversationId, STEP, STARTED);

      expect(yield* takeRecordingSessionMarks(conversationId, "mac-2")).toEqual([]);
      expect(yield* takeRecordingSessionMarks(conversationId)).toEqual([{ ...STEP, timeMs: 0 }]);
    }),
  );

  it.effect("gives its marks to only one of the stops that come at once", () =>
    Effect.gen(function* () {
      const conversationId = randomUUID();
      yield* startRecordingSession(conversationId, "mac-1", STARTED);
      yield* appendRecordingMark(conversationId, STEP, STARTED);

      const stops = yield* Effect.all(
        Array.from({ length: 10 }, () => takeRecordingSessionMarks(conversationId, "mac-1")),
        { concurrency: "unbounded" },
      );

      expect(stops.flat()).toEqual([{ ...STEP, timeMs: 0 }]);
    }),
  );

  it.effect("starts without the marks of the one before it, and ends when cleared", () =>
    Effect.gen(function* () {
      const conversationId = randomUUID();
      yield* startRecordingSession(conversationId, "mac-1", STARTED);
      yield* appendRecordingMark(conversationId, STEP, after(10));
      yield* startRecordingSession(conversationId, undefined, after(1000));
      yield* appendRecordingMark(conversationId, chapter("Again"), after(1200));

      expect(yield* takeRecordingSessionMarks(conversationId)).toEqual([
        { ...chapter("Again"), timeMs: 200 },
      ]);

      yield* startRecordingSession(conversationId, "mac-1", STARTED);
      yield* clearRecordingSession(conversationId);
      expect(yield* appendRecordingMark(conversationId, STEP, STARTED)).toEqual(Option.none());
    }),
  );

  it.effect("keeps every mark sent at once, up to the most a recording holds", () =>
    Effect.gen(function* () {
      const conversationId = randomUUID();
      yield* startRecordingSession(conversationId, "mac-1", STARTED);

      yield* Effect.forEach(
        Array.from({ length: RECORDING_LIMITS.MAX_MARKS + 5 }, (_, index) => index),
        (index) => appendRecordingMark(conversationId, chapter(`Mark ${index}`), after(index)),
        { concurrency: 20 },
      );

      const marks = yield* takeRecordingSessionMarks(conversationId, "mac-1");
      expect(new Set(marks.map(({ text }) => text)).size).toBe(RECORDING_LIMITS.MAX_MARKS);
    }),
  );

  it.effect("is forgotten an hour after it started, however many marks it took", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const conversationId = randomUUID();
      const key = `recording-session:${conversationId}`;
      const hour = Duration.toMillis(Duration.hours(1));
      yield* startRecordingSession(conversationId, "mac-1", STARTED);
      const kept = yield* use((client) => client.pttl(key));
      expect(kept).toBeGreaterThan(hour - 60_000);
      expect(kept).toBeLessThanOrEqual(hour);

      yield* use((client) => client.pexpire(key, 60_000));
      yield* appendRecordingMark(conversationId, STEP, STARTED);
      expect(yield* use((client) => client.pttl(key))).toBeLessThanOrEqual(60_000);

      yield* use((client) => client.pexpireat(key, 1));
      expect(yield* appendRecordingMark(conversationId, STEP, STARTED)).toEqual(Option.none());
      expect(yield* takeRecordingSessionMarks(conversationId, "mac-1")).toEqual([]);
    }),
  );

  it.effect("is neither read nor changed from another member's conversation", () =>
    Effect.gen(function* () {
      const own = randomUUID();
      const other = randomUUID();
      yield* startRecordingSession(own, "mac-1", STARTED);
      yield* appendRecordingMark(own, STEP, STARTED);

      expect(yield* appendRecordingMark(other, STEP, STARTED)).toEqual(Option.none());
      expect(yield* takeRecordingSessionMarks(other, "mac-1")).toEqual([]);
      yield* startRecordingSession(other, "mac-1", STARTED);
      yield* clearRecordingSession(other);

      expect(yield* takeRecordingSessionMarks(own, "mac-1")).toEqual([{ ...STEP, timeMs: 0 }]);
    }),
  );
});
