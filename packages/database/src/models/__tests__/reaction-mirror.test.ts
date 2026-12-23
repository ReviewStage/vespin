import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { reactAgentMessage } from "../agent-message-reactions.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";
import { pinManagerChat } from "../manager-chat-pins.js";
import { reactManagerChat } from "../manager-chat-reactions.js";
import { backfillReactionMirror, readReactionMirrorDrift } from "../reaction-mirror.js";

const CHAT_ID = "a1a1a1a1";

const AT = new Date("2026-12-23T12:00:00Z");

const IN_STEP = { unresolved: 0, missing: 0, unsourced: 0 };

const mark = { messageId: CHAT_ID, now: AT };

const thumb = { ...mark, kind: "thumbsup", emoji: "👍" };

const openWorld = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const owner = yield* openAccount;
  const guest = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, guest);
  const manager = yield* openManagerAgent(owner, workspaceId);
  const worker = yield* openAgentOnOwnTask(owner, workspaceId);
  yield* writeManagerChatMessage(owner, {
    agentId: manager.id,
    id: CHAT_ID,
    clientKey: randomUUID(),
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "Ship the new icon?",
    attachments: [],
    inReplyTo: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    now: AT,
  });
  const lineId = randomUUID();
  const lineMessageId = randomUUID();
  yield* sql`insert into messages (id, user_id, conversation_id, seq, client_id, role, parts, placed_at, sender, sender_agent_id)
    values (${lineMessageId}, ${owner}, ${manager.conversationId}, 900001, ${lineId}, 'user', '[]', now(), 'agent', ${worker})`;
  const given = { senderAgentId: worker, lineId, reactorAgentId: manager.id, now: AT };
  const heard = { ...given, kind: "eyes", emoji: "👀", reacted: true };
  const byGuest = { ...thumb, agentId: manager.id, by: MANAGER_CHAT_AUTHOR.PERSON, reacted: true };
  const byManager = { ...byGuest, by: MANAGER_CHAT_AUTHOR.AGENT };
  const pin = { ...mark, agentId: manager.id, by: MANAGER_CHAT_AUTHOR.PERSON, pinned: true };
  yield* reactAgentMessage(heard);
  yield* reactManagerChat(guest, byGuest);
  yield* reactManagerChat(owner, byManager);
  yield* pinManagerChat(guest, pin);

  const marks = Effect.all({
    reactions: sql`select r.message_id = ${lineMessageId} as "onLine", r.actor_user_id as "user", r.actor_agent_id as agent, r.kind
      from reaction r join message m on m.id = r.message_id join thread t on t.id = m.thread_id
      where t.id = ${manager.id} or t.id = ${manager.conversationId} order by r.kind, r.actor_user_id nulls first`,
    pins: sql`select pinned_by_user_id as "user" from message where thread_id = ${manager.id} and pinned_at is not null`,
  });

  const onLine = { onLine: true, user: null, agent: manager.id, kind: "eyes" };
  const managers = { onLine: false, user: null, agent: manager.id, kind: "thumbsup" };
  const guests = { onLine: false, user: guest, agent: null, kind: "thumbsup" };

  return {
    sql,
    owner,
    guest,
    manager,
    heard,
    byGuest,
    byManager,
    pin,
    marks,
    lineMessageId,
    onLine,
    managers,
    guests,
  };
});

const expectInStep = Effect.gen(function* () {
  expect(yield* readReactionMirrorDrift).toMatchObject({ reactions: IN_STEP, pins: IN_STEP });
});

it.layer(getTestDB())("the reaction and pin mirror", (it) => {
  it.effect("copies each mark onto its message, and takes it back off", () =>
    Effect.gen(function* () {
      const world = yield* openWorld;
      const { guest, owner, marks } = world;
      expect(yield* marks).toEqual({
        reactions: [world.onLine, world.managers, world.guests],
        pins: [{ user: guest }],
      });
      yield* expectInStep;

      yield* reactAgentMessage({ ...world.heard, reacted: false });
      yield* reactManagerChat(owner, { ...world.byManager, reacted: false });
      expect((yield* marks).reactions).toEqual([world.guests]);
      yield* reactManagerChat(guest, { ...world.byGuest, reacted: false });
      yield* pinManagerChat(owner, { ...world.pin, pinned: false });
      expect(yield* marks).toEqual({ reactions: [], pins: [] });
      yield* expectInStep;
    }),
  );

  it.effect("drops a deleted member's reactions and keeps their pin with no name", () =>
    Effect.gen(function* () {
      const { sql, guest, marks, onLine, managers } = yield* openWorld;
      yield* sql`delete from "user" where id = ${guest}`;
      expect(yield* marks).toEqual({ reactions: [onLine, managers], pins: [{ user: null }] });
      yield* expectInStep;
    }),
  );

  it.effect("lets a marked message, its Manager, and its workspace be deleted", () =>
    Effect.gen(function* () {
      const { sql, manager, lineMessageId, marks } = yield* openWorld;
      yield* sql`delete from inbox_message where agent_id = ${manager.id}`;
      expect((yield* marks).pins).toEqual([]);
      yield* sql`delete from messages where id = ${lineMessageId}`;
      expect((yield* marks).reactions).toEqual([]);

      const other = yield* openWorld;
      yield* sql`delete from agent where id = ${other.manager.id}`;
      expect(
        yield* sql`select id from reaction where actor_agent_id = ${other.manager.id}`,
      ).toEqual([]);
    }),
  );

  it.effect("backfills marks made before the mirror, by chat id alone too, and only once", () =>
    Effect.gen(function* () {
      const { sql, guest, marks, manager, onLine, managers, guests } = yield* openWorld;
      yield* sql`update manager_chat_reaction set inbox_message_id = null where agent_id = ${manager.id}`;
      yield* sql`update manager_chat_pin set inbox_message_id = null where agent_id = ${manager.id}`;
      yield* sql`delete from reaction`;
      yield* sql`update message set pinned_at = null, pinned_by_user_id = null, pinned_by_agent_id = null`;
      expect((yield* readReactionMirrorDrift).pins.missing).toBeGreaterThan(0);

      yield* backfillReactionMirror;
      yield* backfillReactionMirror;
      expect(yield* marks).toEqual({
        reactions: [onLine, managers, guests],
        pins: [{ user: guest }],
      });
      expect(yield* readReactionMirrorDrift).toMatchObject({
        reactions: { missing: 0, unsourced: 0 },
        pins: { missing: 0, unsourced: 0 },
      });
    }),
  );
});
