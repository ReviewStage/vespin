import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { FROM_MESSAGE_HOW } from "@repo/features/agent-wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "../../origin-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import {
  getTestDB,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openWorkspace,
  takeChatLine,
} from "../../testing/index.js";
import { linkOrigins, readSubjectOrigins, recordOrigin } from "../origins.js";
import { createTask } from "../task-store.js";

const MIGRATION = "20261208214251_origin";

const BACKFILL = 'INSERT INTO "origin';

const taskSubject = (taskId: string) => ({ kind: ORIGIN_SUBJECT.TASK, taskId });

const memberMessage = (managerId: string, chatId: string) => ({
  kind: ORIGIN_KIND.MEMBER_MESSAGE,
  managerId,
  chatId,
});

const runBackfill = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);
  const filling = statements.filter((statement) => statement.startsWith(BACKFILL));

  assert.equal(filling.length, 3);
  yield* Effect.forEach(filling, (statement) => sql.unsafe(statement));
});

it.layer(getTestDB())("origins", (it) => {
  it.effect(
    "a cause is recorded once, and a subject reads its origins first-named first, only by a member of the origin's workspace",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const stranger = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* openWorkspace(stranger);
        const manager = yield* openManagerAgent(owner, workspaceId);
        yield* takeChatLine(manager, { member: owner, chatId: "a1a1a1a1", turnId: null });

        const asked = {
          workspaceId,
          source: memberMessage(manager.id, "a1a1a1a1"),
          requesterUserId: owner,
        };

        const askedId = yield* recordOrigin(asked);
        assert.equal(yield* recordOrigin(asked), askedId);

        const initiative = { kind: ORIGIN_KIND.INITIATIVE, agentId: manager.id };

        const initiativeId = yield* recordOrigin({
          workspaceId,
          source: initiative,
          requesterUserId: null,
        });

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspaceId,
          name: "Ship it",
        });

        yield* linkOrigins(taskSubject(taskId), [
          { originId: askedId, how: ORIGIN_LINK_HOW.NAMED },
        ]);
        yield* linkOrigins(taskSubject(taskId), [
          { originId: initiativeId, how: ORIGIN_LINK_HOW.INHERITED },
          { originId: askedId, how: ORIGIN_LINK_HOW.ONLY },
        ]);

        assert.deepEqual(yield* readSubjectOrigins(owner, taskSubject(taskId)), [
          {
            id: askedId,
            workspaceId,
            source: memberMessage(manager.id, "a1a1a1a1"),
            requesterUserId: owner,
            how: ORIGIN_LINK_HOW.NAMED,
          },
          {
            id: initiativeId,
            workspaceId,
            source: initiative,
            requesterUserId: null,
            how: ORIGIN_LINK_HOW.INHERITED,
          },
        ]);
        assert.deepEqual(yield* readSubjectOrigins(stranger, taskSubject(taskId)), []);
      }),
  );

  it.effect(
    "the backfill records each message a task or agent came from once, its member the requester, and skips one whose line is gone",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        yield* takeChatLine(manager, { member: owner, chatId: "b2b2b2b2", turnId: null });

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspaceId,
          name: "Ship it",
          fromMessage: { agentId: manager.id, chatId: "b2b2b2b2", how: FROM_MESSAGE_HOW.NAMED },
        });

        const { id: orphanId } = yield* createTask(owner, {
          organizationId: workspaceId,
          name: "Ship that",
          fromMessage: { agentId: manager.id, chatId: "c3c3c3c3", how: FROM_MESSAGE_HOW.ONLY },
        });

        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        yield* db
          .update(agentTable)
          .set({
            fromMessage: {
              agentId: manager.id,
              chatId: "b2b2b2b2",
              how: FROM_MESSAGE_HOW.INFERRED,
            },
          })
          .where(eq(agentTable.id, agentId));

        yield* runBackfill;
        yield* runBackfill;

        const [fromTask] = yield* readSubjectOrigins(owner, taskSubject(taskId));

        const fromAgent = yield* readSubjectOrigins(owner, {
          kind: ORIGIN_SUBJECT.AGENT,
          agentId,
        });

        assert.deepEqual(
          [
            fromTask?.source,
            fromTask?.requesterUserId,
            fromTask?.how,
            fromAgent.map((found) => [found.id, found.how]),
          ],
          [
            memberMessage(manager.id, "b2b2b2b2"),
            owner,
            ORIGIN_LINK_HOW.NAMED,
            [[fromTask?.id, ORIGIN_LINK_HOW.INFERRED]],
          ],
        );
        assert.deepEqual(yield* readSubjectOrigins(owner, taskSubject(orphanId)), []);
      }),
  );
});
