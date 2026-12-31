import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { memberDb } from "../../core/scoped-db.js";
import {
  createTask,
  getTestDB,
  migrationStatements,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openRunningTurn,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { type ManagerChatWrite, writeManagerChatMessage } from "../manager-chat-messages.js";
import { readMessageMirrorDrift } from "../message-mirror.js";

const ROOT = "a1a1a1a1";

const REPLY = "b1b1b1b1";

const AT = new Date("2026-12-06T12:00:00Z");

const said = (agentId: string, write: Partial<ManagerChatWrite>): ManagerChatWrite => ({
  agentId,
  id: ROOT,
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
  ...write,
});

const openWorld = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const owner = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const manager = yield* openManagerAgent(owner, workspaceId);
  yield* writeManagerChatMessage(yield* memberDb(owner), said(manager.id, {}));
  yield* writeManagerChatMessage(
    yield* memberDb(owner),
    said(manager.id, { id: REPLY, text: "Drafting", inReplyTo: ROOT }),
  );

  return { sql, owner, workspaceId, manager };
});

const openTask = Effect.fnUntraced(function* (owner: string, workspaceId: string) {
  const { id: taskId } = yield* createTask(owner, { organizationId: workspaceId, name: "Icon" });
  const agentId = yield* openTaskAgent(owner, workspaceId, taskId);
  const itemId = yield* openInboxItem(owner, workspaceId, taskId, agentId, true);

  return { taskId, agentId, itemId };
});

const commentOn = Effect.fnUntraced(function* (
  taskId: string,
  place: { readonly workspaceId: string; readonly author: string },
) {
  const sql = yield* SqlClient.SqlClient;
  const threadId = randomUUID();
  const commentId = randomUUID();
  yield* sql`insert into description_comment_thread (id, workspace_id, task_id, scope, quote, section, status, revision, created_at, updated_at)
    values (${threadId}, ${place.workspaceId}, ${taskId}, 'words', 'the plan', 'Plan', 'open', 1, now(), now())`;
  yield* sql`insert into description_comment (id, thread_id, workspace_id, task_id, seq, kind, actor, user_id, words, created_at)
    values (${commentId}, ${threadId}, ${place.workspaceId}, ${taskId}, 1, 'comment', 'member', ${place.author}, 'Why?', ${AT})`;

  return { threadId, commentId };
});

it.layer(getTestDB())("the message mirror", (it) => {
  it.effect("follows a transcript message from its first write to its deletion", () =>
    Effect.gen(function* () {
      const { sql, owner, manager } = yield* openWorld;
      const target = { userId: owner, conversationId: manager.conversationId };
      const turnId = yield* openRunningTurn(target, [{ member: owner }]);
      const id = randomUUID();

      const mirrored = Effect.map(
        sql`select t.kind, t.conversation_id as "conversation", m.client_key as "clientKey", m.revision::int as revision,
            m.turn_id as "turn", m.finished_at is not null as finished, m.author_agent_id as "agent",
            m.awaits_turn_id as "awaits", m.external_author as "external"
          from message m join thread t on t.id = m.thread_id where m.id = ${id}`,
        (rows) => rows[0],
      );

      yield* sql`insert into messages (id, user_id, conversation_id, seq, turn_id, client_id, role, parts, placed_at, sender, sender_name, sender_agent_id, awaits_turn_id)
        values (${id}, ${owner}, ${manager.conversationId}, 900001, ${turnId}, 'line-1', 'assistant', '[]', now(), 'agent', 'Ada', ${manager.id}, ${turnId})`;
      yield* sql`update messages set revision = 2 where id = ${id}`;

      const streaming = {
        kind: "transcript",
        conversation: manager.conversationId,
        clientKey: "line-1",
        revision: 2,
        turn: turnId,
        finished: false,
        agent: manager.id,
        awaits: turnId,
        external: { name: "Ada" },
      };

      expect(yield* mirrored).toEqual(streaming);

      yield* sql`update messages set revision = 3, finished_at = now(), sender_agent_id = ${randomUUID()}, awaits_turn_id = ${randomUUID()} where id = ${id}`;
      expect(yield* mirrored).toEqual({
        ...streaming,
        revision: 3,
        finished: true,
        agent: null,
        awaits: null,
      });

      yield* sql`delete from messages where id = ${id}`;
      expect(yield* mirrored).toBeUndefined();
    }),
  );

  it.effect("keeps a chat reply in its root's thread, with the summary, edits, and pin", () =>
    Effect.gen(function* () {
      const { sql, manager } = yield* openWorld;

      const source = yield* sql<{
        readonly id: string;
        readonly chatId: string;
      }>`select id, chat_id as "chatId" from inbox_message where agent_id = ${manager.id}`;

      const rootId = source.find((row) => row.chatId === ROOT)?.id ?? null;
      const replyId = source.find((row) => row.chatId === REPLY)?.id ?? null;

      yield* sql`update message set pinned_at = now(), pinned_by_agent_id = ${manager.id} where id = ${replyId}`;
      yield* sql`insert into inbox_message_version (message_id, text, written_at, replaced_at) values (${replyId}, 'Drafting', ${AT}, ${AT})`;
      yield* sql`update inbox_message set text = 'Drafted', edited_at = now() where id = ${replyId}`;

      const [reply] = yield* sql`
        select t.parent_message_id as "parent", t.thread_summary ->> 'count' as "replies", m.text, m.author_agent_id as "author",
          m.edit_history as "edits", m.pinned_at is not null as "pinned", root.thread_id as "rootThread"
        from message m join thread t on t.id = m.thread_id join message root on root.id = t.parent_message_id
        where m.id = ${replyId}`;

      expect(reply).toEqual({
        parent: rootId,
        replies: "1",
        text: "Drafted",
        author: manager.id,
        edits: [
          {
            text: "Drafting",
            written_at: "2026-12-06T12:00:00+00:00",
            replaced_at: "2026-12-06T12:00:00+00:00",
          },
        ],
        pinned: true,
        rootThread: manager.id,
      });

      yield* sql`delete from inbox_message where id = ${rootId}`;
      expect(yield* sql`select id from message where id = ${replyId}`).toEqual([]);
    }),
  );

  it.effect("copies a comment and an Inbox reply, and forgets a deleted account in both", () =>
    Effect.gen(function* () {
      const { sql, owner, workspaceId, manager } = yield* openWorld;
      const guest = yield* openAccount;
      const { taskId, itemId } = yield* openTask(owner, workspaceId);
      const { threadId, commentId } = yield* commentOn(taskId, { workspaceId, author: guest });
      const askId = randomUUID();
      yield* sql`insert into inbox_message (id, item_id, author, user_id, addressee_id, text, created_at)
        values (${askId}, ${itemId}, 'member', ${guest}, ${guest}, 'Go', ${AT})`;
      yield* sql`insert into description_comment_version (comment_id, words, written_at, replaced_at) values (${commentId}, 'What?', ${AT}, ${AT})`;
      yield* sql`update description_comment_thread set status = 'resolved' where id = ${threadId}`;

      const copies = sql`
        select t.kind, t.status, coalesce(t.task_id, t.inbox_item_id) as "anchor", m.role, m.text,
          m.author_user_id as "author", m.addressee_user_id as "addressee", m.edit_history -> 0 ->> 'text' as "before"
        from message m join thread t on t.id = m.thread_id where m.id in (${askId}, ${commentId}) order by t.kind`;

      const comment = {
        kind: "description_comment",
        status: "resolved",
        anchor: taskId,
        role: "user",
        text: "Why?",
        author: guest,
        addressee: null,
        before: "What?",
      };

      const reply = {
        kind: "inbox",
        status: null,
        anchor: itemId,
        role: "user",
        text: "Go",
        author: guest,
        addressee: guest,
        before: null,
      };

      expect(yield* copies).toEqual([comment, reply]);

      yield* writeManagerChatMessage(
        yield* memberDb(guest),
        said(manager.id, { id: "c1c1c1c1", authorKind: MANAGER_CHAT_AUTHOR.PERSON }),
      );
      yield* sql`delete from "user" where id = ${guest}`;
      expect(yield* copies).toEqual([
        { ...comment, author: null },
        { ...reply, author: null, addressee: null },
      ]);
    }),
  );

  it.effect("outlives the workspace a task moved out of, and goes with the one it is in", () =>
    Effect.gen(function* () {
      const { sql, owner, workspaceId } = yield* openWorld;
      const { taskId, agentId, itemId } = yield* openTask(owner, workspaceId);
      const { commentId } = yield* commentOn(taskId, { workspaceId, author: owner });
      const askId = randomUUID();
      yield* sql`insert into inbox_message (id, item_id, author, text, created_at) values (${askId}, ${itemId}, 'agent', 'Go', ${AT})`;

      const next = yield* openWorkspace(owner);
      yield* sql`update task set organization_id = ${next}, number = 900001 where id = ${taskId}`;
      yield* sql`update agent set organization_id = ${next} where id = ${agentId}`;
      yield* sql`update inbox_item set organization_id = ${next} where id = ${itemId}`;
      yield* sql`update description_comment_thread set workspace_id = ${next} where task_id = ${taskId}`;
      yield* sql`update description_comment set workspace_id = ${next} where task_id = ${taskId}`;
      const left = sql`select id from message where id in (${askId}, ${commentId})`;

      yield* sql`delete from organization where id = ${workspaceId}`;
      expect(yield* left).toHaveLength(2);
      yield* sql`delete from organization where id = ${next}`;
      expect(yield* left).toEqual([]);
    }),
  );

  it.effect("copies a chat root from before the triggers when a reply arrives", () =>
    Effect.gen(function* () {
      const { sql, owner, manager } = yield* openWorld;
      yield* sql`delete from thread where agent_id = ${manager.id}`;
      yield* writeManagerChatMessage(
        yield* memberDb(owner),
        said(manager.id, { id: "d1d1d1d1", text: "Also", inReplyTo: ROOT }),
      );
      expect(
        yield* sql`select chat_id as "chatId" from message m join thread t on t.id = m.thread_id where t.agent_id = ${manager.id} order by seq`,
      ).toEqual([{ chatId: ROOT }, { chatId: "d1d1d1d1" }]);
    }),
  );

  it.effect("follows a pin the last release writes, and copies the pins from before it", () =>
    Effect.gen(function* () {
      const { sql, owner, manager } = yield* openWorld;
      const drift = Effect.map(readMessageMirrorDrift, ({ pins }) => pins);

      const pinned = sql`
        select chat_id as "chatId", pinned_at as "at", pinned_by_user_id as "user", pinned_by_agent_id as "agent"
        from message where pinned_at is not null order by chat_id`;

      yield* sql`insert into manager_chat_pin (agent_id, message_id, pinned_by_kind, pinned_by_user_id, pinned_at)
        values (${manager.id}, ${ROOT}, 'person', ${owner}, ${AT}), (${manager.id}, ${REPLY}, 'agent', null, ${AT})`;

      const both = [
        { chatId: ROOT, at: AT, user: owner, agent: null },
        { chatId: REPLY, at: AT, user: null, agent: manager.id },
      ];

      expect(yield* pinned).toEqual(both);

      yield* sql`update message set pinned_at = null, pinned_by_user_id = null, pinned_by_agent_id = null`;
      expect(yield* drift).toEqual({ rows: 2, missing: 2, differing: 0, unsourced: 0 });

      const copy = (yield* migrationStatements("20261231044250_message_pin_mirror")).find(
        (statement) => statement.startsWith('UPDATE "message"'),
      );

      yield* sql.unsafe(copy ?? "");
      expect(yield* pinned).toEqual(both);
      expect(yield* drift).toEqual({ rows: 2, missing: 0, differing: 0, unsourced: 0 });

      yield* sql`delete from manager_chat_pin where message_id = ${ROOT}`;
      expect(yield* pinned).toEqual(both.slice(1));
      yield* sql`delete from manager_chat_pin where message_id = ${REPLY}`;
    }),
  );

  it.effect(
    "copies every row from before the triggers, and only what a second run finds missing",
    () =>
      Effect.gen(function* () {
        const { sql, owner, workspaceId, manager } = yield* openWorld;
        const { taskId, itemId } = yield* openTask(owner, workspaceId);
        const { commentId } = yield* commentOn(taskId, { workspaceId, author: owner });
        const lineId = randomUUID();
        const askId = randomUUID();
        yield* sql`insert into messages (id, user_id, conversation_id, seq, client_id, role, parts, placed_at, sender, sender_name)
        values (${lineId}, ${owner}, ${manager.conversationId}, 900002, 'line-2', 'user', '[]', now(), 'automation', 'Nightly')`;
        yield* sql`insert into inbox_message (id, item_id, author, text, created_at) values (${askId}, ${itemId}, 'agent', 'Go?', ${AT})`;
        yield* sql`insert into description_comment_version (id, comment_id, words, written_at, replaced_at)
        values (${randomUUID()}, ${commentId}, 'What?', ${AT}, now())`;

        const statements = yield* migrationStatements("20261231043111_thread_message_backfill");

        const backfill = Effect.forEach(statements, (statement) => sql.unsafe(statement), {
          discard: true,
        });

        const drift = Effect.map(
          readMessageMirrorDrift,
          ({ unsourced, pins: _pins, ...sources }) => ({
            rows: Object.values(sources).every((source) => source.rows > 0),
            missing: Object.values(sources).map((source) => source.missing > 0),
            differing: Object.values(sources).reduce((sum, source) => sum + source.differing, 0),
            unsourced,
          }),
        );

        const none = {
          rows: true,
          missing: [false, false, false, false],
          differing: 0,
          unsourced: 0,
        };

        yield* sql`delete from thread`;
        expect(yield* drift).toEqual({ ...none, missing: [true, true, true, true] });

        yield* backfill;
        expect(yield* drift).toEqual(none);

        yield* sql`delete from message where id = ${lineId}`;
        yield* sql`update message set text = 'Kept' where id = ${askId}`;
        yield* backfill;
        expect(yield* drift).toEqual({ ...none, differing: 1 });
      }),
  );
});
