import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Tracer } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { Redis, RedisFailure } from "../../core/redis.js";
import { memberDb } from "../../core/scoped-db.js";
import { pushDevice } from "../../schemas/push-device.js";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openRunningTurn,
  openWorkspace,
  planOf,
} from "../../testing/index.js";
import { readAgent } from "../agent-store.js";
import { readLiveActivityState } from "../live-activity-state.js";
import {
  claimLiveActivityStart,
  forgetLiveActivityToken,
  LIVE_ACTIVITY_TOKEN,
  type LiveActivityRead,
  listLiveActivityPhones,
  listOverdueLiveActivityMembers,
  listRunningAgentTurns,
  pullLiveActivityRefreshDue,
  recordAgentsWidgetPushed,
  recordLiveActivityEnded,
  recordLiveActivityPushed,
  recordLiveActivityRefreshDue,
  registerLiveActivityToken,
  releaseLiveActivityStart,
} from "../live-activity-store.js";
import { listPushDevices, registerPushDevice, unregisterPushDevice } from "../push-device-store.js";

const openAgent = Effect.gen(function* () {
  const userId = yield* openAccount;
  const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
  const { conversationId } = Option.getOrThrow(yield* readAgent(userId, agentId));

  return { userId, agentId, conversationId };
});

it.layer(getTestDB())("a member's running agents", (it) => {
  it.effect(
    "are theirs alone, found through the open turns' index in a cached statement's plan",
    () =>
      Effect.gen(function* () {
        const { agentId, ...target } = yield* openAgent;
        const { agentId: _, ...stranger } = yield* openAgent;
        const turnId = yield* openRunningTurn(target, []);
        yield* openRunningTurn(stranger, []);

        const spans: Tracer.Span[] = [];

        const tracer = Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        });

        const running = yield* listRunningAgentTurns(target.userId).pipe(Effect.withTracer(tracer));

        expect(running.map((turn) => [turn.agentId, turn.turnId])).toEqual([[agentId, turnId]]);

        const statements = spans.flatMap((span) => span.attributes.get("db.query.text") ?? []);

        expect(statements).toHaveLength(1);
        expect(yield* planOf(statements.join())).toMatch(/\bturns_open_deadline\b/);
      }),
  );
});

const phoneWithActivity = Effect.gen(function* () {
  const userId = yield* openAccount;
  const db = yield* memberDb(userId);
  const phone = { token: randomUUID(), environment: PUSH_ENVIRONMENT.SANDBOX };
  yield* registerPushDevice(db, { ...phone, bundleId: "dev.vespin.ios" });
  yield* registerLiveActivityToken(db, phone, LIVE_ACTIVITY_TOKEN.START, "start");
  const [standing] = yield* listLiveActivityPhones(userId);
  assert.ok(standing);

  return { userId, db, phone, pushDeviceId: standing.pushDeviceId };
});

const overdueAt = (at: Date, userId: string) =>
  Effect.map(listOverdueLiveActivityMembers(at, 1_000), (members) =>
    members.filter((member) => member.userId === userId).map(({ dueAt }) => dueAt),
  );

const NEVER_STARTED = { startedAt: null, activityToken: null };

const START = new Date("2026-12-31T12:00:00Z");

const after = (ms: number) => new Date(START.getTime() + ms);

it.layer(getTestDB())("a phone's live activity", (it) => {
  it.effect("is started by one of two refreshes that read the same standing", () =>
    Effect.gen(function* () {
      const { userId, pushDeviceId } = yield* phoneWithActivity;
      const claim = { startToken: "start", read: NEVER_STARTED, now: START };

      const claims = yield* Effect.all(
        [claim, claim].map((each) => claimLiveActivityStart(userId, pushDeviceId, each)),
        { concurrency: "unbounded" },
      );

      expect(claims.filter((claimed) => claimed)).toHaveLength(1);
    }),
  );

  it.effect("is swept from its start until a refresh books it, then at the booked time", () =>
    Effect.gen(function* () {
      const { userId, pushDeviceId } = yield* phoneWithActivity;
      yield* claimLiveActivityStart(userId, pushDeviceId, {
        startToken: "start",
        read: NEVER_STARTED,
        now: START,
      });

      expect(yield* overdueAt(START, userId)).toEqual([START]);
      expect((yield* listLiveActivityPhones(userId))[0]?.refreshDueAt).toBeNull();

      const book = (read: Date | null, dueAt: Date | null) =>
        recordLiveActivityRefreshDue(userId, pushDeviceId, { read, dueAt });

      expect(yield* book(null, after(60_000))).toBe(true);
      expect(yield* book(null, after(90_000))).toBe(false);
      expect(yield* overdueAt(after(59_999), userId)).toEqual([]);
      expect(yield* overdueAt(after(60_000), userId)).toEqual([after(60_000)]);

      expect(yield* pullLiveActivityRefreshDue(userId, after(70_000))).toBe(false);
      expect(yield* pullLiveActivityRefreshDue(userId, after(10_000))).toBe(true);
      expect(yield* book(after(10_000), null)).toBe(true);
      expect(yield* overdueAt(after(90_000), userId)).toEqual([]);
    }),
  );

  it.effect("leaves the sweep when its start is released", () =>
    Effect.gen(function* () {
      const { userId, pushDeviceId } = yield* phoneWithActivity;
      yield* claimLiveActivityStart(userId, pushDeviceId, {
        startToken: "start",
        read: NEVER_STARTED,
        now: START,
      });
      yield* releaseLiveActivityStart(userId, pushDeviceId, START);

      expect(yield* overdueAt(after(1), userId)).toEqual([]);
      expect((yield* listLiveActivityPhones(userId))[0]?.startedAt).toBeNull();
    }),
  );

  it.effect("keeps what was pushed as it was sent, until another activity replaces it", () =>
    Effect.gen(function* () {
      const { userId, db, phone, pushDeviceId } = yield* phoneWithActivity;
      const sentState = JSON.stringify({ running: 1, waiting: 0, agents: [{ title: "007" }] });
      const push = { sentAt: START, sentState };
      yield* registerLiveActivityToken(db, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, "first");
      const [started] = yield* listLiveActivityPhones(userId);
      assert.ok(started?.startedAt);
      yield* recordLiveActivityPushed(userId, pushDeviceId, {
        ...push,
        startedAt: started.startedAt,
        activityToken: "first",
      });
      yield* recordAgentsWidgetPushed(userId, pushDeviceId, push);

      expect(yield* listLiveActivityPhones(userId)).toMatchObject([
        { ...push, widgetSentAt: START, widgetSentState: sentState },
      ]);

      yield* registerLiveActivityToken(db, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, "second");
      yield* registerLiveActivityToken(db, phone, LIVE_ACTIVITY_TOKEN.START, "start-again");
      expect(yield* listLiveActivityPhones(userId)).toMatchObject([
        {
          startedAt: started.startedAt,
          sentState: null,
          widgetSentAt: null,
          widgetSentState: null,
        },
      ]);
    }),
  );

  it.effect("keeps a replacement token's standing from a write that read the token before it", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;
      const database = yield* Database;
      const sqlClient = yield* SqlClient.SqlClient;

      const writes = [
        (userId: string, id: string, read: LiveActivityRead) =>
          claimLiveActivityStart(userId, id, { startToken: "start", read, now: START }),
        recordLiveActivityEnded,
        (userId: string, id: string) =>
          forgetLiveActivityToken(userId, id, LIVE_ACTIVITY_TOKEN.ACTIVITY, "first"),
        (userId: string, id: string, { startedAt }: LiveActivityRead) =>
          recordLiveActivityPushed(userId, id, {
            startedAt: startedAt ?? START,
            activityToken: "first",
            sentAt: START,
            sentState: "{}",
          }),
      ];

      for (const write of writes) {
        const { userId, db, phone, pushDeviceId } = yield* phoneWithActivity;

        const register = (token: string) =>
          registerLiveActivityToken(db, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, token);

        yield* register("first");
        const [read] = yield* listLiveActivityPhones(userId);
        assert.ok(read?.startedAt);
        let replaced = false;

        yield* write(userId, pushDeviceId, read).pipe(
          Effect.provideService(Redis, {
            ...redis,
            use: (call) =>
              Effect.suspend(() => {
                if (replaced) return redis.use(call);
                replaced = true;

                return register("second").pipe(
                  Effect.provideService(Redis, redis),
                  Effect.provideService(Database, database),
                  Effect.provideService(SqlClient.SqlClient, sqlClient),
                  Effect.orDie,
                  Effect.andThen(redis.use(call)),
                );
              }),
          }),
        );

        expect(yield* listLiveActivityPhones(userId)).toEqual([
          { ...read, activityToken: "second" },
        ]);
      }
    }),
  );

  it.effect("is kept in Redis for 30 days after its last push", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const { userId, pushDeviceId } = yield* phoneWithActivity;
      yield* recordAgentsWidgetPushed(userId, pushDeviceId, { sentAt: START, sentState: "{}" });

      const seconds = yield* use((client) =>
        client.ttl(`live-activity:state:${userId}:${pushDeviceId}`),
      );

      expect(seconds).toBeGreaterThan(2_591_900);
      expect(seconds).toBeLessThanOrEqual(2_592_000);
    }),
  );

  it.effect("is forgotten with its phone, and nothing is recorded for a phone that is gone", () =>
    Effect.gen(function* () {
      const { userId, db, phone, pushDeviceId } = yield* phoneWithActivity;
      const own = { userId, pushDeviceId };
      yield* registerLiveActivityToken(db, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, "activity");
      expect(yield* readLiveActivityState(own)).not.toBeNull();

      yield* unregisterPushDevice(db, phone);
      expect(yield* readLiveActivityState(own)).toBeNull();

      const due = { read: null, dueAt: START };
      expect(yield* recordLiveActivityRefreshDue(userId, pushDeviceId, due)).toBe(false);
      yield* recordAgentsWidgetPushed(userId, pushDeviceId, { sentAt: START, sentState: "{}" });
      expect(yield* readLiveActivityState(own)).toBeNull();
    }),
  );

  it.effect("is dropped by the sweep when its phone went without it", () =>
    Effect.gen(function* () {
      const { userId, pushDeviceId } = yield* phoneWithActivity;
      yield* recordLiveActivityRefreshDue(userId, pushDeviceId, { read: null, dueAt: START });
      yield* Database.use((db) => db.delete(pushDevice).where(eq(pushDevice.id, pushDeviceId)));

      expect(yield* overdueAt(START, userId)).toEqual([]);
      expect(yield* readLiveActivityState({ userId, pushDeviceId })).toBeNull();
    }),
  );

  it.effect("does not keep its phone from being unregistered while Redis is down", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;
      const { userId, db, phone } = yield* phoneWithActivity;

      const removed = yield* unregisterPushDevice(db, phone).pipe(
        Effect.provideService(Redis, {
          ...redis,
          use: () => Effect.fail(new RedisFailure({ reason: "down" })),
        }),
      );

      expect(removed).toBe(true);
      expect(yield* listPushDevices(userId)).toEqual([]);
    }),
  );
});
