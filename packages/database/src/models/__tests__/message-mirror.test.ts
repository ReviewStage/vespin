import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect, Fiber } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openRunningTurn,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { type ManagerChatWrite, writeManagerChatMessage } from "../manager-chat-messages.js";
import { backfillMessageMirror, readMessageMirrorDrift } from "../message-mirror.js";
import { createTask } from "../task-store.js";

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
  yield* writeManagerChatMessage(owner, said(manager.id, {}));
  yield* writeManagerChatMessage(
    owner,
    said(manager.id, { id: REPLY, text: "Drafting", inReplyTo: ROOT }),
  );

  return { sql, owner, workspaceId, manager };
});

const commentOn = (
  taskId: string,
  place: { readonly workspaceId: string; readonly author: string },
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const threadId = randomUUID();
    const commentId = randomUUID();
    yield* sql`insert into description_comment_thread (id, workspace_id, task_id, scope, quote, section, status, revision, created_at, updated_at)
      values (${threadId}, ${place.workspaceId}, ${taskId}, 'words', 'the plan', 'Plan', 'open', 1, now(), now())`;
    yield* sql`insert into description_comment (id, thread_id, workspace_id, task_id, seq, kind, actor, user_id, words, created_at)
      values (${commentId}, ${threadId}, ${place.workspaceId}, ${taskId}, 1, 'comment', 'member', ${place.author}, 'Why?', now())`;

    return { threadId, commentId };
  });

const IN_STEP = { missing: 0, differing: 0 };

const expectInStep = Effect.gen(function* () {
  expect(yield* readMessageMirrorDrift).toMatchObject({
    commentThreads: IN_STEP,
    comments: IN_STEP,
    inboxRoots: IN_STEP,
    inboxReplies: IN_STEP,
    transcripts: IN_STEP,
    unsourced: 0,
  });
});

it.layer(getTestDB())("the message mirror", (it) => {
  it.effect("copies a transcript message's parts when it finishes, not while it streams", () =>
    Effect.gen(function* () {
      const { sql, owner, manager } = yield* openWorld;
      const target = { userId: owner, conversationId: manager.conversationId };
      const turnId = yield* openRunningTurn(target, [{ member: owner }]);
      const id = randomUUID();

      const mirrored = Effect.map(
        sql<{
          readonly threadId: string;
          readonly organizationId: string | null;
          readonly clientKey: string;
          readonly parts: unknown;
        }>`select m.thread_id as "threadId", t.organization_id as "organizationId", m.client_key as "clientKey", m.parts
          from message m join thread t on t.id = m.thread_id where m.id = ${id}`,
        (rows) => rows[0],
      );

      yield* sql`insert into messages (id, user_id, conversation_id, seq, turn_id, client_id, role, parts, placed_at)
        values (${id}, ${owner}, ${manager.conversationId}, 900001, ${turnId}, 'line-1', 'assistant', '[]', now())`;
      yield* sql`update messages set parts = '[{"type":"text","text":"Half"}]', revision = 2 where id = ${id}`;

      const streaming = yield* mirrored;
      expect(streaming).toMatchObject({
        threadId: manager.conversationId,
        clientKey: "line-1",
        parts: null,
      });
      expect(streaming?.organizationId).toBeTypeOf("string");

      yield* sql`update messages set parts = '[{"type":"text","text":"Whole"}]', revision = 3, finished_at = now() where id = ${id}`;
      expect((yield* mirrored)?.parts).toEqual([{ type: "text", text: "Whole" }]);

      yield* sql`update messages set parts = '[{"type":"text","text":"Scrubbed"}]' where id = ${id}`;
      expect((yield* mirrored)?.parts).toEqual([{ type: "text", text: "Scrubbed" }]);
      yield* expectInStep;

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

      const rootId = source.find((row) => row.chatId === ROOT)?.id;
      const replyId = source.find((row) => row.chatId === REPLY)?.id;

      yield* sql`update message set pinned_at = now(), pinned_by_agent_id = ${manager.id} where id = ${replyId ?? null}`;
      yield* sql`insert into inbox_message_version (message_id, text, written_at, replaced_at) values (${replyId ?? null}, 'Drafting', ${AT}, ${AT})`;
      yield* sql`update inbox_message set text = 'Drafted', edited_at = now() where id = ${replyId ?? null}`;

      const [reply] = yield* sql`
        select t.parent_message_id as "parent", t.thread_summary ->> 'count' as "replies", m.text, m.author_agent_id as "author",
          m.edit_history as "edits", m.pinned_at is not null as "pinned", root.thread_id as "rootThread"
        from message m join thread t on t.id = m.thread_id join message root on root.id = t.parent_message_id
        where m.id = ${replyId ?? null}`;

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

      yield* sql`delete from inbox_message where id = ${rootId ?? null}`;
      expect(yield* sql`select id from message where id = ${replyId ?? null}`).toEqual([]);
      yield* expectInStep;
    }),
  );

  it.effect("lets an account be deleted, and forgets it as a message's author", () =>
    Effect.gen(function* () {
      const { sql, owner, workspaceId, manager } = yield* openWorld;
      const guest = yield* openAccount;

      const { id: taskId } = yield* createTask(owner, {
        organizationId: workspaceId,
        name: "Icon",
      });

      const agentId = yield* openTaskAgent(owner, workspaceId, taskId);
      const itemId = yield* openInboxItem(owner, workspaceId, taskId, agentId, true);
      const { commentId } = yield* commentOn(taskId, { workspaceId, author: guest });
      const askId = randomUUID();
      yield* sql`insert into inbox_message (id, item_id, author, user_id, addressee_id, text, created_at)
        values (${askId}, ${itemId}, 'member', ${guest}, ${guest}, 'Go', now())`;
      yield* writeManagerChatMessage(
        guest,
        said(manager.id, { id: "c1c1c1c1", authorKind: MANAGER_CHAT_AUTHOR.PERSON }),
      );

      yield* sql`delete from "user" where id = ${guest}`;
      expect(
        yield* sql`select author_user_id as author, addressee_user_id as addressee from message where id in (${askId}, ${commentId})`,
      ).toEqual([
        { author: null, addressee: null },
        { author: null, addressee: null },
      ]);
      yield* expectInStep;

      yield* sql`delete from organization where id = ${workspaceId}`;
      yield* sql`delete from "user" where id = ${owner}`;
      expect(
        yield* sql`select id from thread where organization_id = ${workspaceId} or agent_id = ${manager.id}`,
      ).toEqual([]);
      yield* expectInStep;
    }),
  );

  it.effect("backfills rows written before it, and takes a reply to one not yet copied", () =>
    Effect.gen(function* () {
      const { sql, owner, workspaceId, manager } = yield* openWorld;

      const { id: taskId } = yield* createTask(owner, {
        organizationId: workspaceId,
        name: "Icon",
      });

      yield* commentOn(taskId, { workspaceId, author: owner });
      yield* openRunningTurn({ userId: owner, conversationId: manager.conversationId }, [
        { member: owner },
      ]);
      yield* sql`delete from thread`;
      expect(yield* sql`select id from message`).toEqual([]);

      yield* writeManagerChatMessage(
        owner,
        said(manager.id, { id: "d1d1d1d1", text: "Also", inReplyTo: ROOT }),
      );
      expect(yield* sql`select chat_id as "chatId" from message order by seq`).toEqual([
        { chatId: ROOT },
        { chatId: "d1d1d1d1" },
      ]);
      expect((yield* readMessageMirrorDrift).transcripts.missing).toBeGreaterThan(0);

      const backfill = yield* Effect.forkChild(backfillMessageMirror);
      yield* TestClock.adjust("10 seconds");
      yield* Fiber.join(backfill);
      yield* expectInStep;

      yield* sql`update message set broadcast = true where chat_id = 'd1d1d1d1' and author_agent_id = ${manager.id}`;
      yield* sql`update message set edit_history = '[{"text":"Never written"}]' where thread_id = ${manager.id}`;
      const drift = yield* readMessageMirrorDrift;
      expect([drift.inboxRoots.differing, drift.inboxReplies.differing]).toEqual([1, 1]);
    }),
  );
});
