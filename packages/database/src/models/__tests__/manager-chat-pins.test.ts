import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { MANAGER_CHAT_OUTCOME, writeManagerChatMessage } from "../manager-chat-messages.js";
import {
  MANAGER_CHAT_PIN_OUTCOME,
  type ManagerChatPinWrite,
  pinManagerChat,
  readManagerChatPins,
} from "../manager-chat-pins.js";

const SAID_AT = new Date("2026-12-07T12:00:00Z");
const FIRST_PIN = new Date("2026-12-07T13:00:00Z");
const SECOND_PIN = new Date("2026-12-07T14:00:00Z");

const named = (userId: string, name: string) =>
  Effect.flatMap(Database, (db) => db.update(user).set({ name }).where(eq(user.id, userId)));

const say = (owner: string, agentId: string, id: string) =>
  Effect.gen(function* () {
    const written = yield* writeManagerChatMessage(owner, {
      agentId,
      id,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: `Message ${id}`,
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: SAID_AT,
    });

    assert.equal(written.status, MANAGER_CHAT_OUTCOME.DONE);
  });

const pin = (
  agentId: string,
  messageId: string,
  rest: Partial<ManagerChatPinWrite> = {},
): ManagerChatPinWrite => ({
  agentId,
  messageId,
  by: MANAGER_CHAT_AUTHOR.PERSON,
  pinned: true,
  now: FIRST_PIN,
  ...rest,
});

const openSharedManager = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const outsider = yield* openAccount;
  yield* named(owner, "Ada");
  yield* named(teammate, "Grace");
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);
  const manager = yield* openManagerAgent(owner, workspaceId);
  yield* say(owner, manager.id, "a1a1a1a1");
  yield* say(owner, manager.id, "b2b2b2b2");

  return { owner, teammate, outsider, agentId: manager.id };
});

it.layer(getTestDB())("a Manager chat's pins", (it) => {
  it.effect(
    "are shared: a teammate reads who pinned each, newest first, and may unpin another's",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, agentId } = yield* openSharedManager;
        yield* pinManagerChat(owner, pin(agentId, "a1a1a1a1"));
        yield* pinManagerChat(teammate, pin(agentId, "b2b2b2b2", { now: SECOND_PIN }));

        const read = yield* readManagerChatPins(teammate, agentId);

        assert.deepEqual(
          read.map((given) => [given.messageId, given.pinnedByName, given.pinnedAt.toISOString()]),
          [
            ["b2b2b2b2", "Grace", SECOND_PIN.toISOString()],
            ["a1a1a1a1", "Ada", FIRST_PIN.toISOString()],
          ],
        );

        const unpinned = yield* pinManagerChat(
          teammate,
          pin(agentId, "a1a1a1a1", { pinned: false }),
        );

        assert.deepEqual(unpinned, { status: MANAGER_CHAT_PIN_OUTCOME.DONE, changed: true });
        assert.deepEqual(
          (yield* readManagerChatPins(owner, agentId)).map((given) => given.messageId),
          ["b2b2b2b2"],
        );
      }),
  );

  it.effect("keep the first pinner when a second member pins the same message", () =>
    Effect.gen(function* () {
      const { owner, teammate, agentId } = yield* openSharedManager;
      yield* pinManagerChat(owner, pin(agentId, "a1a1a1a1"));

      const again = yield* pinManagerChat(teammate, pin(agentId, "a1a1a1a1", { now: SECOND_PIN }));

      assert.deepEqual(again, { status: MANAGER_CHAT_PIN_OUTCOME.DONE, changed: false });
      assert.deepEqual(
        (yield* readManagerChatPins(owner, agentId)).map((given) => given.pinnedByName),
        ["Ada"],
      );
    }),
  );

  it.effect("are neither set nor read by an account outside the Manager's workspace", () =>
    Effect.gen(function* () {
      const { owner, outsider, agentId } = yield* openSharedManager;
      yield* pinManagerChat(owner, pin(agentId, "a1a1a1a1"));

      const refused = yield* pinManagerChat(outsider, pin(agentId, "b2b2b2b2"));
      const unpin = yield* pinManagerChat(outsider, pin(agentId, "a1a1a1a1", { pinned: false }));

      assert.deepEqual(refused, { status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE });
      assert.deepEqual(unpin, { status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE });
      assert.deepEqual(yield* readManagerChatPins(outsider, agentId), []);
      assert.equal((yield* readManagerChatPins(owner, agentId)).length, 1);
    }),
  );
});
