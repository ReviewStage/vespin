import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { FROM_MESSAGE_HOW } from "@repo/features/agent-wire";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "../../origin-vocabulary.js";
import { agentTable } from "../../schemas/agent.js";
import {
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
  takeChatLine,
} from "../../testing/index.js";
import {
  linkOrigins,
  readAgentOriginsUngated,
  readSubjectOrigins,
  recordOrigin,
} from "../origins.js";
import { createTask } from "../task-store.js";

const MIGRATION = "20261208215446_origin";

const BACKFILL = 'INSERT INTO "origin';

const taskSubject = (taskId: string) => ({ kind: ORIGIN_SUBJECT.TASK, taskId });

const memberMessage = (managerId: string, chatId: string) => ({
  kind: ORIGIN_KIND.MEMBER_MESSAGE,
  managerId,
  chatId,
});

const runBackfill = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const statements = yield* migrationStatements(MIGRATION);
  const filling = statements.filter((statement) => statement.startsWith(BACKFILL));

  assert.equal(filling.length, 3);
  yield* Effect.forEach(filling, (statement) => client.unsafe(statement));
});

it.layer(getTestDB())("origins", (it) => {
  it.effect(
    "a cause is recorded once, and a subject reads its origins first-named first, each only to a reader who can reach its source, while the service reads an agent's whole",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const stranger = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);
        const chief = yield* openChiefOfStaff(owner, workspaceId);
        const manager = yield* openManagerAgent(owner, workspaceId);

        yield* takeChatLine(chief, { member: owner, chatId: "a1a1a1a1", turnId: null });

        const asked = { source: memberMessage(chief.id, "a1a1a1a1"), requesterUserId: owner };
        const askedId = yield* recordOrigin(asked);

        assert.equal(yield* recordOrigin(asked), askedId);

        const initiative = { kind: ORIGIN_KIND.INITIATIVE, agentId: manager.id };
        const initiativeId = yield* recordOrigin({ source: initiative, requesterUserId: null });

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

        const fromInitiative = {
          id: initiativeId,
          workspaceId,
          source: initiative,
          requesterUserId: null,
          how: ORIGIN_LINK_HOW.INHERITED,
        };

        assert.deepEqual(yield* readSubjectOrigins(owner, taskSubject(taskId)), [
          {
            id: askedId,
            workspaceId,
            source: memberMessage(chief.id, "a1a1a1a1"),
            requesterUserId: owner,
            how: ORIGIN_LINK_HOW.NAMED,
          },
          fromInitiative,
        ]);
        assert.deepEqual(yield* readSubjectOrigins(teammate, taskSubject(taskId)), [
          fromInitiative,
        ]);
        assert.deepEqual(yield* readSubjectOrigins(stranger, taskSubject(taskId)), []);

        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const agentSubject = { kind: ORIGIN_SUBJECT.AGENT, agentId };

        yield* linkOrigins(agentSubject, [
          { originId: askedId, how: ORIGIN_LINK_HOW.INHERITED },
          { originId: initiativeId, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        assert.deepEqual(
          [
            yield* readSubjectOrigins(stranger, agentSubject),
            (yield* readAgentOriginsUngated(agentId)).map((each) => each.id),
          ],
          [[], [askedId, initiativeId]],
        );
      }),
  );

  it.effect(
    "the backfill records each message a task or agent came from once, its member the requester, and skips a reference it cannot match",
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

        const { id: goneId } = yield* createTask(owner, {
          organizationId: workspaceId,
          name: "Ship that",
          fromMessage: { agentId: manager.id, chatId: "c3c3c3c3", how: FROM_MESSAGE_HOW.ONLY },
        });

        const { id: malformedId } = yield* createTask(owner, {
          organizationId: workspaceId,
          name: "Ship those",
          fromMessage: { agentId: "manager", chatId: "b2b2b2b2", how: FROM_MESSAGE_HOW.ONLY },
        });

        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);

        yield* db
          .update(agentTable)
          .set({
            fromMessage: sql`jsonb_build_object('agentId', ${manager.id}::text, 'chatId', 'b2b2b2b2', 'how', 'guessed')`,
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
        assert.deepEqual(
          [
            yield* readSubjectOrigins(owner, taskSubject(goneId)),
            yield* readSubjectOrigins(owner, taskSubject(malformedId)),
          ],
          [[], []],
        );
      }),
  );
});
