import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { stampPresence } from "@repo/database/models/presence-store";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openRunningTurn, startTask } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { inboxPushOf, inboxPushResponseOf } from "@repo/features/inbox-push-wire";
import { INBOX_ASK, INBOX_ASK_STATUS, INBOX_REPLY } from "@repo/features/inbox-wire";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { TURN_STATUS, unparsedWire } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { postToInbox } from "../agents/coder-host/inbox.js";
import { answerInboxAsk, taskInboxItems } from "../inbox/inbox-store.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { APNS_PUSH_TYPE } from "./apns.js";
import { pushSettledTurn, pushThreadSettled, releaseHeldPushes } from "./inbox-pushes.js";

/**
 * What reaches a member's phone, over a real store and the recording APNs
 * sender: an agent's decide pushes the member its thread waits on, and
 * nobody else of the workspace, an alert naming the thread with its options
 * as buttons, the ids the app answers it by, and the member's Inbox count as
 * its badge; its answer sends that member a background push naming the
 * thread with the badge it leaves. A Manager's turn pushes the member who
 * asked for it, not its owner.
 *
 * Synthetic accounts, tasks, and device tokens throughout.
 */

const BUNDLE_ID = "dev.vespin.ios";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** A phone registered under the account, its token synthetic hex as Apple spells one, by a build that named the API version given, or none. */
const phoneOf = (userId: string, apiVersion?: number) =>
  Effect.gen(function* () {
    const phone = {
      token: randomUUID().replaceAll("-", "").repeat(2),
      environment: PUSH_ENVIRONMENT.SANDBOX,
      bundleId: BUNDLE_ID,
    };

    yield* registerPushDevice(userId, apiVersion === undefined ? phone : { ...phone, apiVersion });

    return phone;
  });

/** Member A's agent on a task of A's workspace nobody is assigned, with member B beside A, each with a phone. */
const openWorkspaceAgent = Effect.gen(function* () {
  const a = yield* openUser;
  const b = yield* openUser;
  const task = yield* startTask(a, { name: "Teammate invitations" });
  yield* joinWorkspace(task.workspaceId, b);

  const started = yield* createAgent(a, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: "acme/relay",
    descriptionSnapshot: "# Teammate invitations\n",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  assert.ok(Option.isSome(started));
  const { agent } = started.value;

  const poster = {
    userId: a,
    taskId: task.id,
    agentId: agent.id,
    organizationId: agent.organizationId,
    conversationId: agent.conversationId,
  };

  return {
    poster,
    agent,
    conversationId: agent.conversationId,
    phoneOfA: yield* phoneOf(a),
    phoneOfB: yield* phoneOf(b),
  };
});

/** Past the window of the member's last activity, and the sweep run then; what it took. */
const walkAway = Effect.gen(function* () {
  yield* TestClock.adjust("2 minutes");

  return yield* releaseHeldPushes(yield* Clock.currentTimeMillis);
});

/** The phones each alert went to, in order, as their tokens. */
const alertedTokens = (sender: {
  readonly sent: readonly { pushType: string; device: { token: string } }[];
}) =>
  sender.sent
    .filter((each) => each.pushType === APNS_PUSH_TYPE.ALERT)
    .map((each) => each.device.token);

/** A sandbox door a post with words alone never opens. */
const noSandbox = () => Promise.reject(new Error("the sandbox was opened"));

it.layer(getTestDB())("a push to a member's phone", (it) => {
  it.effect(
    "a decide pushes the member it waits on alone, with its options and ids, and its answer clears it with the badge it leaves",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const { poster, phoneOfA } = yield* openWorkspaceAgent;
        yield* postToInbox(
          poster,
          unparsedWire({
            key: "invite-queue",
            to: `[@Ada](${encodeMention({ kind: MENTION_KIND.PERSON, userId: poster.userId }, { workspace: "acme", repository: null })})`,
            title: "Which queue sends the invitation emails?",
            body: "\n  The repo runs [@Postgres](https://github.com/acme/relay/blob/HEAD/db.ts) **already**.  \nPick `one`:\n\n- outbox\n- Redis",
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [
                { label: "Postgres outbox", detail: "No new service." },
                { label: "Redis" },
              ],
              recommended: "Postgres outbox",
            },
          }),
          noSandbox,
        );
        const [item] = yield* taskInboxItems(poster.userId, poster.taskId);
        assert.ok(item !== undefined);

        const asking = item.thread?.find(
          (message) => message.ask?.status === INBOX_ASK_STATUS.OPEN,
        );

        assert.ok(asking !== undefined);

        assert.deepEqual(sender.sent, [
          {
            device: phoneOfA,
            pushType: "alert",
            collapseId: item.id,
            payload: {
              aps: {
                alert: {
                  title: "Which queue sends the invitation emails?",
                  body: "The repo runs @Postgres already.\nPick one:\n• outbox\n• Redis",
                },
                "thread-id": poster.taskId,
                category: "inbox-decide",
                "mutable-content": 1,
                sound: "default",
                badge: 1,
              },
              kind: "ask",
              itemId: item.id,
              messageId: asking.id,
              agentId: poster.agentId,
              taskId: poster.taskId,
              revision: item.revision,
              ask: "decide",
              options: ["Postgres outbox", "Redis"],
              recommended: ["Postgres outbox"],
              markdown:
                "The repo runs [@Postgres](https://github.com/acme/relay/blob/HEAD/db.ts) **already**.  \nPick `one`:\n\n- outbox\n- Redis",
            },
          },
        ]);

        // The app reads the payload back: the second button answers with the second option.
        assert.deepEqual(
          inboxPushResponseOf(inboxPushOf(sender.sent[0]?.payload), { actionId: "1" }),
          {
            route: `/inbox/${item.id}`,
            press: { kind: "choose", itemId: item.id, messageId: asking.id, option: "Redis" },
          },
        );

        yield* answerInboxAsk(poster.userId, item.id, {
          answers: { ask: asking.id, reply: INBOX_REPLY.CHOSE, choices: ["Redis"] },
          text: "",
          clientKey: randomUUID(),
        });
        yield* pushThreadSettled(item.id);
        assert.deepEqual(sender.sent.slice(1), [
          {
            device: phoneOfA,
            pushType: "background",
            payload: {
              aps: { "content-available": 1, badge: 0 },
              kind: "settled",
              itemId: item.id,
            },
          },
        ]);
      }).pipe(Effect.provide(sender.layer));
    },
  );

  it.effect(
    "a Manager's failed turn held at the asker's desk is sent to the member who asked, not its owner",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const owner = yield* openUser;
        const asker = yield* openUser;
        const { workspaceId } = yield* startTask(owner, { name: "Workspace" });
        yield* joinWorkspace(workspaceId, asker);

        const started = yield* createAgent(owner, {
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

        const { conversationId } = Option.getOrThrow(started).agent;
        yield* phoneOf(owner);
        const askersPhone = yield* phoneOf(asker);

        const turnId = yield* openRunningTurn({ userId: owner, conversationId }, [
          { member: asker },
        ]);

        const db = yield* Database;
        yield* db.update(turns).set({ status: TURN_STATUS.FAILED }).where(eq(turns.id, turnId));
        yield* stampPresence(asker);

        yield* pushSettledTurn({
          userId: owner,
          conversationId,
          turnId,
          status: TURN_STATUS.FAILED,
          failure: "timed_out",
          ranMs: 1000,
        });
        assert.deepEqual(alertedTokens(sender), []);

        assert.equal(yield* walkAway, 1);
        assert.deepEqual(alertedTokens(sender), [askersPhone.token]);
      }).pipe(Effect.provide(sender.layer));
    },
  );
});
