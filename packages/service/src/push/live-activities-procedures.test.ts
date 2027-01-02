import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { listLiveActivityPhones } from "@repo/database/models/live-activity-store";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAccount,
  openAgentConversation,
  openRunningTurn,
  openWorkspace,
} from "@repo/database/testing";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { HTTP_METHOD, TURN_STATUS, type WireBoundaryInput } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Duration, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { type Answer, hostedAnswer } from "../testing/hosted-route.js";
import {
  APNS_LIVE_ACTIVITY_EVENT,
  APNS_PUSH_TYPE,
  type ApnsNotification,
  type ApnsSender,
} from "./apns.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "./live-activities.js";
import { liveActivitiesProcedures } from "./live-activities-procedures.js";

const ORIGIN = "https://app.test";
const START_TOKEN_PATH = "/api/account/live-activities/start-token";
const ACTIVITY_TOKEN_PATH = "/api/account/live-activities/activity-token";
const ENDED_PATH = "/api/account/live-activities/ended";
const BUNDLE_ID = "dev.vespin.ios";

const DONE: Answer = { status: HOSTED_HTTP_STATUS.OK, body: { done: true } };

const token = () => randomUUID().replaceAll("-", "").repeat(2).toUpperCase();

const openAccounts = (sender: Layer.Layer<ApnsSender> | Layer.Layer<never> = Layer.empty) =>
  Effect.gen(function* () {
    const [owner, other] = [yield* openAccount, yield* openAccount];

    const phone = { deviceToken: token(), environment: PUSH_ENVIRONMENT.PRODUCTION };
    yield* registerPushDevice(yield* memberDb(owner), {
      token: phone.deviceToken.toLowerCase(),
      environment: phone.environment,
      bundleId: BUNDLE_ID,
    });

    const bearers = new Map([
      [`Bearer ${owner}`, owner],
      [`Bearer ${other}`, other],
    ]);

    const procedures = liveActivitiesProcedures({
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
        ),
    });

    const ask = (path: string, userId: string, body: WireBoundaryInput) =>
      answer(procedures, post(path, userId, body), sender);

    return { owner, other, phone, ask };
  });

const answer = (
  procedures: ReturnType<typeof liveActivitiesProcedures>,
  request: Request,
  sender: Layer.Layer<ApnsSender> | Layer.Layer<never>,
) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      sender,
    );

    const response = yield* hostedAnswer({ liveActivities: procedures }, services, request);
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

function post(path: string, userId: string, body: WireBoundaryInput) {
  return new Request(new URL(path, ORIGIN), {
    method: HTTP_METHOD.POST,
    headers: { "content-type": "application/json", authorization: `Bearer ${userId}` },
    body: JSON.stringify(body),
  });
}

const activityPushes = (sent: readonly ApnsNotification[]) =>
  sent.flatMap(({ pushType, device, payload: { aps } }) =>
    pushType === APNS_PUSH_TYPE.LIVE_ACTIVITY
      ? [[device.token, aps.event, aps["content-state"]?.running]]
      : [],
  );

const runningAgent = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const conversationId = yield* openAgentConversation(userId, workspaceId);
    yield* openRunningTurn({ userId, conversationId }, []);

    return conversationId;
  });

it.layer(getTestDB())("the live activities route", (it) => {
  it.effect(
    "a token lands on the bearer's own phone in lower case, and one for another's phone is answered not found",
    () =>
      Effect.gen(function* () {
        const { owner, other, phone, ask } = yield* openAccounts();
        const [startToken, activityToken] = [token(), token()];

        assert.deepEqual(yield* ask(START_TOKEN_PATH, other, { ...phone, token: startToken }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.deepEqual(yield* listLiveActivityPhones(owner), []);

        assert.deepEqual(
          yield* ask(START_TOKEN_PATH, owner, { ...phone, token: startToken }),
          DONE,
        );
        assert.deepEqual(
          yield* ask(ACTIVITY_TOKEN_PATH, owner, { ...phone, token: activityToken }),
          DONE,
        );
        const [standing] = yield* listLiveActivityPhones(owner);
        assert.equal(standing?.startToken, startToken.toLowerCase());
        assert.equal(standing?.activityToken, activityToken.toLowerCase());
        assert.deepEqual(yield* listLiveActivityPhones(other), []);
      }),
  );

  it.effect("an end forgets the bearer's own activity, and another's end leaves it standing", () =>
    Effect.gen(function* () {
      const { owner, other, phone, ask } = yield* openAccounts();
      const activityToken = token();
      yield* ask(START_TOKEN_PATH, owner, { ...phone, token: token() });
      yield* ask(ACTIVITY_TOKEN_PATH, owner, { ...phone, token: activityToken });

      assert.deepEqual(yield* ask(ENDED_PATH, other, phone), DONE);
      const [kept] = yield* listLiveActivityPhones(owner);
      assert.equal(kept?.activityToken, activityToken.toLowerCase());

      assert.deepEqual(yield* ask(ENDED_PATH, owner, phone), DONE);
      const [ended] = yield* listLiveActivityPhones(owner);
      assert.equal(ended?.activityToken, null);
      assert.equal(ended?.startedAt, null);
    }),
  );

  it.effect("each start token, as a launch sends, pushes the widget its state again", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const { owner, phone, ask } = yield* openAccounts(sender.layer);

      yield* ask(START_TOKEN_PATH, owner, { ...phone, token: token() });
      yield* ask(START_TOKEN_PATH, owner, { ...phone, token: token() });

      assert.equal(
        sender.sent.filter((sent) => sent.pushType === APNS_PUSH_TYPE.BACKGROUND).length,
        2,
      );
    });
  });

  it.effect("an activity token pushes what changed since the start", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const { owner, phone, ask } = yield* openAccounts(sender.layer);
      const [startToken, activityToken] = [token(), token()];
      const workspaceId = yield* openWorkspace(owner);
      yield* runningAgent(owner, workspaceId);
      yield* ask(START_TOKEN_PATH, owner, { ...phone, token: startToken });

      yield* TestClock.adjust(Duration.seconds(30));
      yield* runningAgent(owner, workspaceId);
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* ask(ACTIVITY_TOKEN_PATH, owner, { ...phone, token: activityToken });

      assert.deepEqual(activityPushes(sender.sent), [
        [startToken.toLowerCase(), APNS_LIVE_ACTIVITY_EVENT.START, 1],
        [activityToken.toLowerCase(), APNS_LIVE_ACTIVITY_EVENT.UPDATE, 2],
      ]);
    }).pipe(Effect.provide(sender.layer));
  });

  it.effect("an activity token that arrives after all work finished ends the activity", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const { owner, phone, ask } = yield* openAccounts(sender.layer);
      const [startToken, activityToken] = [token(), token()];
      const conversationId = yield* runningAgent(owner, yield* openWorkspace(owner));
      yield* ask(START_TOKEN_PATH, owner, { ...phone, token: startToken });

      yield* (yield* Database)
        .update(turns)
        .set({ status: TURN_STATUS.SETTLED, settledAt: yield* DateTime.nowAsDate })
        .where(eq(turns.conversationId, conversationId));
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      const [finished] = yield* listLiveActivityPhones(owner);
      assert.equal(finished?.startedAt, null);

      yield* ask(ACTIVITY_TOKEN_PATH, owner, { ...phone, token: activityToken });

      assert.deepEqual(activityPushes(sender.sent), [
        [startToken.toLowerCase(), APNS_LIVE_ACTIVITY_EVENT.START, 1],
        [activityToken.toLowerCase(), APNS_LIVE_ACTIVITY_EVENT.END, 0],
      ]);
      const [ended] = yield* listLiveActivityPhones(owner);
      assert.equal(ended?.activityToken, null);
      assert.equal(ended?.startedAt, null);
    }).pipe(Effect.provide(sender.layer));
  });
});
