import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { user } from "../../schemas/auth.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  deleteDroppedManagerChat,
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "../manager-chat-messages.js";
import {
  MANAGER_CHAT_PIN_OUTCOME,
  type ManagerChatPinWrite,
  pinManagerChat,
  pinMessage,
  readManagerChatPins,
  readMessagePins,
} from "../manager-chat-pins.js";

const SAID_AT = new Date("2026-12-07T12:00:00Z");
const FIRST_PIN = new Date("2026-12-07T13:00:00Z");
const SECOND_PIN = new Date("2026-12-07T14:00:00Z");

const named = (userId: string, name: string) =>
  Effect.flatMap(Database, (db) => db.update(user).set({ name }).where(eq(user.id, userId)));

const say = (owner: string, agentId: string, id: string, clientKey = randomUUID()) =>
  Effect.gen(function* () {
    const written = yield* writeManagerChatMessage(yield* memberDb(owner), {
      agentId,
      id,
      clientKey,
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
    "answer the transaction that wrote a pin or an unpin, which the sync log names for the pin, and none for a pin that changed nothing",
    () =>
      Effect.gen(function* () {
        const { owner, agentId } = yield* openSharedManager;
        const sql = yield* SqlClient.SqlClient;

        const loggedPins = (txid: string | undefined) =>
          sql<{
            txid: string;
          }>`select txid::text as txid from sync_log where table_name = 'manager_chat_pin' and txid::text = ${txid ?? ""}`;

        const txidOf = (outcome: Effect.Success<ReturnType<typeof pinManagerChat>>) =>
          outcome.status === MANAGER_CHAT_PIN_OUTCOME.DONE ? outcome.txid : undefined;

        const pinned = txidOf(yield* pinManagerChat(owner, pin(agentId, "a1a1a1a1")));
        const again = txidOf(yield* pinManagerChat(owner, pin(agentId, "a1a1a1a1")));

        const unpinned = txidOf(
          yield* pinManagerChat(owner, pin(agentId, "a1a1a1a1", { pinned: false })),
        );

        assert.deepEqual(
          [(yield* loggedPins(pinned)).length > 0, again, (yield* loggedPins(unpinned)).length > 0],
          [true, undefined, true],
        );
      }),
  );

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

        assert.deepEqual(
          [unpinned.status, unpinned.status === MANAGER_CHAT_PIN_OUTCOME.DONE && unpinned.changed],
          [MANAGER_CHAT_PIN_OUTCOME.DONE, true],
        );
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

  it.effect(
    "go with a member's Inbox reply when its thread is rewound away, leaving the Inbox's copy",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);
        const askKey = randomUUID();
        yield* say(owner, manager.id, "a1a1a1a1", askKey);

        const [reply] = yield* db
          .insert(inboxMessage)
          .values({
            itemId,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            text: "Ship it",
            clientKey: randomUUID(),
            createdAt: SAID_AT,
          })
          .returning({ id: inboxMessage.id });

        const inboxMessageId = reply?.id ?? assert.fail("the reply was not written");

        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: manager.id,
          id: "c3c3c3c3",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada",
          text: "Ship it",
          attachments: [],
          inReplyTo: "a1a1a1a1",
          inboxMessageId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: SAID_AT,
        });
        yield* pinManagerChat(owner, pin(manager.id, "c3c3c3c3"));

        yield* deleteDroppedManagerChat(yield* memberDb(owner), manager.id, {
          turnIds: [],
          lineIds: [],
          lineKeys: [askKey],
        });

        const kept = yield* db
          .select({ text: inboxMessage.text })
          .from(inboxMessage)
          .where(eq(inboxMessage.id, inboxMessageId));

        assert.deepEqual(yield* readManagerChatPins(owner, manager.id), []);
        assert.deepEqual(kept, [{ text: "Ship it" }]);
      }),
  );

  it.effect(
    "are set and read on a coding agent's Inbox message by its own id, never an outsider's",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const outsider = yield* openAccount;
        yield* named(owner, "Ada");
        const workspaceId = yield* openWorkspace(owner);
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const itemId = yield* openInboxItem(owner, workspaceId, null, agentId, true);

        const [message] = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, itemId));

        const messageId = message?.id ?? assert.fail("the item has no message");

        const write = {
          agentId,
          messageId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: FIRST_PIN,
        };

        const pinned = yield* pinMessage(owner, write);
        const refused = yield* pinMessage(outsider, { ...write, pinned: false });

        assert.deepEqual(
          [pinned.status, pinned.status === MANAGER_CHAT_PIN_OUTCOME.DONE && pinned.changed],
          [MANAGER_CHAT_PIN_OUTCOME.DONE, true],
        );
        assert.deepEqual(refused, { status: MANAGER_CHAT_PIN_OUTCOME.NO_MESSAGE });
        assert.deepEqual(
          (yield* readMessagePins(owner, [messageId])).map((given) => [
            given.messageId,
            given.pinnedByName,
          ]),
          [[messageId, "Ada"]],
        );
        assert.deepEqual(yield* readMessagePins(outsider, [messageId]), []);
      }),
  );

  it.effect(
    "given to an Inbox reply by its own id stay on the reply when its chat thread is rewound away",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);
        const askKey = randomUUID();
        yield* say(owner, manager.id, "a1a1a1a1", askKey);

        const [reply] = yield* db
          .insert(inboxMessage)
          .values({
            itemId,
            author: INBOX_MESSAGE_AUTHOR.MEMBER,
            userId: owner,
            text: "Ship it",
            clientKey: randomUUID(),
            createdAt: SAID_AT,
          })
          .returning({ id: inboxMessage.id });

        const inboxMessageId = reply?.id ?? assert.fail("the reply was not written");

        yield* pinMessage(owner, {
          agentId: manager.id,
          messageId: inboxMessageId,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: FIRST_PIN,
        });

        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: manager.id,
          id: "c3c3c3c3",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada",
          text: "Ship it",
          attachments: [],
          inReplyTo: "a1a1a1a1",
          inboxMessageId,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: SAID_AT,
        });

        yield* deleteDroppedManagerChat(yield* memberDb(owner), manager.id, {
          turnIds: [],
          lineIds: [],
          lineKeys: [askKey],
        });

        assert.deepEqual(yield* readManagerChatPins(owner, manager.id), []);
        assert.deepEqual(
          (yield* readMessagePins(owner, [inboxMessageId])).map((given) => given.messageId),
          [inboxMessageId],
        );
      }),
  );
});
