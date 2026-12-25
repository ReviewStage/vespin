import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { memberDb } from "../../core/scoped-db.js";
import type { InboxThreadSummary } from "../../schemas/inbox-message.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import {
  MANAGER_CHAT_OUTCOME,
  type ManagerChatWrite,
  writeManagerChatMessage,
} from "../manager-chat-messages.js";

const ROOT = "a1a1a1a1";

const FIRST_AT = new Date("2026-12-06T12:00:00Z");

const LAST_AT = new Date("2026-12-06T12:05:00Z");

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
  now: FIRST_AT,
  ...write,
});

const write = (userId: string, message: ManagerChatWrite) =>
  Effect.tap(
    Effect.flatMap(memberDb(userId), (db) => writeManagerChatMessage(db, message)),
    (outcome) => Effect.sync(() => assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE)),
  );

const storedSummary = (agentId: string, rootId = ROOT) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const [root] = yield* sql<{
      summary: InboxThreadSummary | null;
    }>`select thread_summary as summary from inbox_message where agent_id = ${agentId} and chat_id = ${rootId}`;

    const summary = root?.summary ?? null;

    return summary === null
      ? null
      : { ...summary, lastAt: summary.lastAt === null ? null : Date.parse(summary.lastAt) };
  });

const openThread = Effect.gen(function* () {
  const owner = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const { id: agentId } = yield* openManagerAgent(owner, workspaceId);

  yield* write(owner, said(agentId, {}));
  yield* write(owner, said(agentId, { id: "b1b1b1b1", text: "Drafting", inReplyTo: ROOT }));
  yield* write(
    owner,
    said(agentId, {
      id: "c1c1c1c1",
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: owner,
      authorName: "Ada Lovelace",
      text: "Go",
      inReplyTo: "b1b1b1b1",
      now: LAST_AT,
    }),
  );

  return { owner, workspaceId, agentId };
});

it.layer(getTestDB())("a thread root's stored summary", (it) => {
  it.effect(
    "is kept by each reply, an ask on a reply, and a reply's removal, in the write's own transaction",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const { owner, workspaceId, agentId } = yield* openThread;

        const agent = {
          kind: MANAGER_CHAT_AUTHOR.AGENT,
          userId: null,
          name: "Release manager",
          firstAt: FIRST_AT.getTime(),
        };

        const ada = {
          kind: MANAGER_CHAT_AUTHOR.PERSON,
          userId: owner,
          name: "Ada Lovelace",
          firstAt: LAST_AT.getTime(),
        };

        assert.deepEqual(yield* storedSummary(agentId), {
          count: 2,
          lastAt: LAST_AT.getTime(),
          repliers: [agent, ada],
          asked: [],
        });

        yield* sql`insert into inbox_item (user_id, organization_id, agent_id, key, revision, version, title, needs_reply, status, posted_at, updated_at)
          values (${owner}, ${workspaceId}, ${agentId}, 'c1c1c1c1', 1, 5, 'Go?', true, ${INBOX_STATUS.OPEN}, now(), now())`;

        assert.deepEqual((yield* storedSummary(agentId))?.asked, ["c1c1c1c1"]);

        yield* sql`delete from inbox_message where agent_id = ${agentId} and chat_id = 'b1b1b1b1'`;

        assert.deepEqual(yield* storedSummary(agentId), {
          count: 1,
          lastAt: LAST_AT.getTime(),
          repliers: [ada],
          asked: ["c1c1c1c1"],
        });

        yield* sql`delete from inbox_message where agent_id = ${agentId} and chat_id = 'c1c1c1c1'`;

        assert.equal(yield* storedSummary(agentId), null, "a root left with no replies has none");
      }),
  );

  it.effect("follows a reply moved to another thread under a new id, in one statement", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const { owner, agentId } = yield* openThread;

      yield* write(owner, said(agentId, { id: "d1d1d1d1", text: "Another topic" }));
      yield* sql`update inbox_message set id = gen_random_uuid(), thread_root = 'd1d1d1d1' where agent_id = ${agentId} and chat_id = 'c1c1c1c1'`;

      assert.deepEqual(
        [
          (yield* storedSummary(agentId))?.count,
          (yield* storedSummary(agentId, "d1d1d1d1"))?.count,
        ],
        [1, 1],
      );
    }),
  );
});
