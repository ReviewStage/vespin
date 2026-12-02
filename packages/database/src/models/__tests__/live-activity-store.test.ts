import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { TURN_ORIGIN, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, openWorkspace, startTask } from "../../testing/index.js";
import { archiveAgent, createAgent } from "../agent-store.js";
import {
  claimLiveActivityStart,
  endLiveActivityOnPhone,
  forgetLiveActivityToken,
  LIVE_ACTIVITY_TOKEN,
  listLiveActivityMembers,
  listLiveActivityPhones,
  listRunningAgentTurns,
  readAgentManagers,
  recordLiveActivityEnded,
  recordLiveActivityPushed,
  registerLiveActivityToken,
  releaseLiveActivityStart,
} from "../live-activity-store.js";
import { registerPushDevice } from "../push-device-store.js";

/**
 * The Live Activity of an account's phones, over a real dialect: a token
 * registers only for a phone the account holds, an update token stamps the
 * activity started where no start did, one account neither
 * reads, registers, nor records another's activity whatever phone id it
 * names, a gone token or an end forgets what it names, and a phone that
 * moves to another account leaves its activity behind; and what it shows is
 * the account's own unarchived agents whose turn runs, the newest turn
 * first, each under the Manager the account sees. Synthetic accounts, agents, and tokens throughout.
 */

const BUNDLE_ID = "dev.vespin.ios";

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

/** A token as Apple spells one: 32 bytes in lower-case hex, synthetic. */
const token = () => randomUUID().replaceAll("-", "").repeat(2);

/** A phone registered under the account, by its device token and gateway. */
const phoneOf = (userId: string) =>
  Effect.gen(function* () {
    const phone = { token: token(), environment: PUSH_ENVIRONMENT.PRODUCTION };
    yield* registerPushDevice(userId, { ...phone, bundleId: BUNDLE_ID });

    return phone;
  });

/** A Manager of the account's in the workspace given; its id. */
const managerIn = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return Option.getOrThrow(started).agent.id;
  });

/** An agent of the account's on a task of its own, with a turn in the status given that started at the instant given; its id and the turn's. */
const agentWithTurn = (userId: string, status: TurnStatus, startedAt: Date) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Session refresh" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: "# Session refresh\n",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    assert.ok(Option.isSome(started));
    const { agent } = started.value;

    const [turn] = yield* (yield* Database)
      .insert(turns)
      .values({
        userId,
        conversationId: agent.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status,
        queuedAt: startedAt,
        startedAt,
      })
      .returning({ id: turns.id });

    assert.ok(turn);

    return { agentId: agent.id, taskId: task.id, turnId: turn.id };
  });

it.layer(getTestDB())("the live activity store", (it) => {
  it.effect(
    "what the activity shows is the account's own unarchived agents whose turn runs, the newest turn first",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const earlier = yield* agentWithTurn(owner, TURN_STATUS.RUNNING, new Date(1_000_000));
        const later = yield* agentWithTurn(owner, TURN_STATUS.RUNNING, new Date(2_000_000));
        yield* agentWithTurn(owner, TURN_STATUS.SETTLED, new Date(3_000_000));
        const archived = yield* agentWithTurn(owner, TURN_STATUS.RUNNING, new Date(4_000_000));
        yield* archiveAgent(owner, archived.agentId, true);
        const theirs = yield* agentWithTurn(other, TURN_STATUS.RUNNING, new Date(5_000_000));

        assert.deepEqual(
          (yield* listRunningAgentTurns(owner)).map((each) => [
            each.agentId,
            each.turnId,
            each.startedAt.getTime(),
          ]),
          [
            [later.agentId, later.turnId, 2_000_000],
            [earlier.agentId, earlier.turnId, 1_000_000],
          ],
        );
        assert.deepEqual(
          (yield* listRunningAgentTurns(other)).map((each) => each.agentId),
          [theirs.agentId],
        );
      }),
  );

  it.effect(
    "an agent works under its task's Manager where the account sees it and reaches the task, and no account reads another's agents' Managers",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, other } = yield* openAccounts;
        const seen = yield* agentWithTurn(owner, TURN_STATUS.RUNNING, new Date(1_000_000));
        const unseen = yield* agentWithTurn(owner, TURN_STATUS.RUNNING, new Date(2_000_000));
        const unreached = yield* agentWithTurn(owner, TURN_STATUS.RUNNING, new Date(3_000_000));

        const [ownTask] = yield* db
          .select({ workspaceId: task.organizationId })
          .from(task)
          .where(eq(task.id, seen.taskId));

        assert.ok(ownTask);
        const ownManager = yield* managerIn(owner, ownTask.workspaceId);
        const theirWorkspace = yield* openWorkspace(other);
        const theirManager = yield* managerIn(other, theirWorkspace);
        yield* db.update(task).set({ managerAgentId: ownManager }).where(eq(task.id, seen.taskId));
        // Note that the store admits no Manager of another workspace, so the row is written as a stale one would stand.
        yield* db
          .update(task)
          .set({ managerAgentId: theirManager })
          .where(eq(task.id, unseen.taskId));

        // Note that a task the account no longer reaches, here one moved to a workspace it is no member of, keeps naming a Manager the account sees.
        yield* db
          .update(task)
          .set({ organizationId: theirWorkspace, managerAgentId: ownManager })
          .where(eq(task.id, unreached.taskId));
        const agentIds = [seen.agentId, unseen.agentId, unreached.agentId];

        assert.deepEqual(
          [...(yield* readAgentManagers(owner, agentIds))].map(([agentId, manager]) => [
            agentId,
            manager.id,
          ]),
          [[seen.agentId, ownManager]],
        );
        assert.equal((yield* readAgentManagers(other, agentIds)).size, 0);
      }),
  );

  it.effect(
    "a token registers for the account's own phone alone, and an update token keeps the start's stamp and state",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const phone = yield* phoneOf(owner);
        const [startToken, activityToken] = [token(), token()];

        assert.equal(
          yield* registerLiveActivityToken(other, phone, LIVE_ACTIVITY_TOKEN.START, startToken),
          false,
        );
        assert.deepEqual(yield* listLiveActivityPhones(owner), []);

        assert.equal(
          yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.START, startToken),
          true,
        );
        const [registered] = yield* listLiveActivityPhones(owner);
        assert.ok(registered);
        assert.equal(registered.startToken, startToken);
        assert.equal(registered.startedAt, null);

        const started = new Date(1_000);
        const claim = { startToken, read: registered, now: started };
        assert.equal(yield* claimLiveActivityStart(owner, registered.pushDeviceId, claim), true);
        assert.equal(yield* claimLiveActivityStart(owner, registered.pushDeviceId, claim), false);
        yield* recordLiveActivityPushed(owner, registered.pushDeviceId, {
          sentAt: started,
          sentState: "{}",
          startedAt: started,
        });
        yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, activityToken);
        const [standing] = yield* listLiveActivityPhones(owner);
        assert.ok(standing?.startedAt);
        assert.equal(standing.startToken, startToken);
        assert.equal(standing.activityToken, activityToken);
        assert.equal(standing.sentState, "{}");
        assert.deepEqual(yield* listLiveActivityPhones(other), []);

        // Note that a newer activity shows nothing the service sent the one it replaced, and an update sent to that one is not recorded against it.
        const replacing = token();
        yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, replacing);
        yield* recordLiveActivityPushed(owner, standing.pushDeviceId, {
          sentAt: new Date(2_000),
          sentState: "stale",
          startedAt: standing.startedAt,
          activityToken,
        });
        const [replaced] = yield* listLiveActivityPhones(owner);
        assert.equal(replaced?.activityToken, replacing);
        assert.equal(replaced?.sentState, null);
      }),
  );

  it.effect("one account neither records nor forgets another's activity by its phone id", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const phone = yield* phoneOf(owner);
      yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.START, token());
      yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, token());
      const [before] = yield* listLiveActivityPhones(owner);
      assert.ok(before);

      assert.ok(before.startToken && before.startedAt && before.activityToken);
      assert.equal(
        yield* claimLiveActivityStart(other, before.pushDeviceId, {
          startToken: before.startToken,
          read: before,
          now: new Date(1_000),
        }),
        false,
      );
      yield* recordLiveActivityPushed(other, before.pushDeviceId, {
        sentAt: before.startedAt,
        sentState: "theirs",
        startedAt: before.startedAt,
      });
      yield* releaseLiveActivityStart(other, before.pushDeviceId, before.startedAt);
      assert.equal(yield* recordLiveActivityEnded(other, before.pushDeviceId, before), false);
      yield* forgetLiveActivityToken(
        other,
        before.pushDeviceId,
        LIVE_ACTIVITY_TOKEN.START,
        before.startToken,
      );
      yield* forgetLiveActivityToken(
        other,
        before.pushDeviceId,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        before.activityToken,
      );
      yield* endLiveActivityOnPhone(other, phone);

      assert.deepEqual(yield* listLiveActivityPhones(owner), [before]);
    }),
  );

  it.effect(
    "a gone push-to-start token is forgotten alone, an end forgets the activity, and the sweep reads the accounts with one standing",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const phone = yield* phoneOf(owner);
        const startToken = token();
        yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.START, startToken);
        const activityToken = token();
        yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, activityToken);
        const [standing] = yield* listLiveActivityPhones(owner);
        assert.ok(standing);
        assert.ok((yield* listLiveActivityMembers(10_000)).includes(owner));

        yield* forgetLiveActivityToken(
          owner,
          standing.pushDeviceId,
          LIVE_ACTIVITY_TOKEN.START,
          startToken,
        );
        const [noStart] = yield* listLiveActivityPhones(owner);
        assert.equal(noStart?.startToken, null);
        assert.equal(noStart?.activityToken, activityToken);

        yield* endLiveActivityOnPhone(owner, phone);
        const [ended] = yield* listLiveActivityPhones(owner);
        assert.equal(ended?.activityToken, null);
        assert.equal(ended?.startedAt, null);
        assert.ok(!(yield* listLiveActivityMembers(10_000)).includes(owner));
      }),
  );

  it.effect(
    "the sweep comes round to every account with an activity standing, the longest unswept first",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;

        for (const userId of [owner, other]) {
          yield* registerLiveActivityToken(
            userId,
            yield* phoneOf(userId),
            LIVE_ACTIVITY_TOKEN.ACTIVITY,
            token(),
          );
        }

        yield* TestClock.adjust("1 minute");
        // Note that this sweep takes every account standing, so the two below see only each other.
        assert.ok((yield* listLiveActivityMembers(10_000)).length >= 2);

        yield* TestClock.adjust("1 minute");
        const [first] = yield* listLiveActivityMembers(1);
        yield* TestClock.adjust("1 minute");
        const [second] = yield* listLiveActivityMembers(1);
        assert.ok(first !== undefined && second !== undefined);
        assert.notEqual(first, second);
      }),
  );

  it.effect("a phone that moves to another account leaves its activity behind", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      const phone = yield* phoneOf(owner);
      yield* registerLiveActivityToken(owner, phone, LIVE_ACTIVITY_TOKEN.ACTIVITY, token());

      yield* registerPushDevice(owner, { ...phone, bundleId: BUNDLE_ID });
      assert.equal((yield* listLiveActivityPhones(owner)).length, 1);

      yield* registerPushDevice(other, { ...phone, bundleId: BUNDLE_ID });
      assert.deepEqual(yield* listLiveActivityPhones(owner), []);
      assert.deepEqual(yield* listLiveActivityPhones(other), []);
    }),
  );
});
