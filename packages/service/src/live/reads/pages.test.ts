import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { writePage } from "@repo/database/models/task-pages";
import { user } from "@repo/database/schemas/auth";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openChiefOfStaff,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { orderedLiveRows } from "@repo/features/live-read";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { pageLineOf, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { agentPagesServed, taskPagesRead, taskPagesServed } from "./pages.js";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

const openAgent = (userId: string, place: { taskId: string }) =>
  Effect.map(
    createAgent(userId, {
      taskId: place.taskId,
      descriptionSnapshot: null,
      prompt: null,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (started) => Option.getOrThrow(started).agent.id,
  );

const liveRowsOf = (statement: LiveStatement) =>
  Effect.gen(function* () {
    const rows = yield* Schema.decodeUnknownEffect(TASK_PAGES_READ.rows)({
      pages: yield* runLive(statement),
    });

    return orderedLiveRows(TASK_PAGES_READ.parts.pages, rows.pages).map(pageLineOf);
  });

const livePagesOf = (reader: string, taskId: string) =>
  liveRowsOf(Option.getOrThrow(taskPagesRead.statements({ userId: reader, id: taskId })).pages);

it.layer(getTestDB())("a task's pages followed live", (it) => {
  it.effect(
    "answer what the held list answers as pages are shown and moved on, and nothing to a stranger",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        const other = yield* startTask(owner, { name: "Billing" });

        const agrees = Effect.gen(function* () {
          const held = yield* taskPagesServed.read({ userId: owner, input: task.id });
          assert.deepEqual(yield* livePagesOf(owner, task.id), held);

          return held;
        });

        assert.deepEqual(yield* agrees, []);

        const shower = {
          kind: PAGE_SHOWER.AGENT,
          agentId: yield* openAgent(owner, { taskId: task.id }),
        } as const;

        const funnel = Option.getOrThrow(
          yield* writePage(
            owner,
            taskPageOwner(task.id),
            { title: "Invite funnel", html: "<p>One</p>" },
            shower,
          ),
        );

        yield* writePage(
          owner,
          taskPageOwner(task.id),
          { title: "Seat pricing", html: "<p>Seats</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId: yield* openAgent(owner, { taskId: task.id }) },
        );
        yield* writePage(
          owner,
          taskPageOwner(other.id),
          { title: "Another task's page", html: "<p>Elsewhere</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId: yield* openAgent(owner, { taskId: other.id }) },
        );
        assert.equal((yield* agrees).length, 2);
        yield* writePage(
          owner,
          taskPageOwner(task.id),
          { pageId: funnel.id, title: "Invite funnel, revised", html: "<p>Two</p>" },
          shower,
        );
        const pages = yield* agrees;
        assert.deepEqual(
          pages.find((page) => page.id === funnel.id)?.title,
          "Invite funnel, revised",
        );
        assert.deepEqual(yield* livePagesOf(stranger, task.id), []);
      }),
  );

  it.effect(
    "the held lists show a Manager's page on the Manager alone, a hidden task's pages to its workspace, and a Chief of Staff's to the member it serves",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        yield* openWorkspace(outsider);
        const task = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
        const coder = yield* openAgent(owner, { taskId: task.id });
        const manager = yield* openManagerAgent(owner, workspace);
        const chief = yield* openChiefOfStaff(owner, workspace);
        const shownBy = (agentId: string) => ({ kind: PAGE_SHOWER.AGENT, agentId }) as const;

        const show = (title: string, home: Parameters<typeof writePage>[1], agentId: string) =>
          Effect.map(
            writePage(owner, home, { title, html: "<h1>One</h1>" }, shownBy(agentId)),
            (page) => Option.getOrThrow(page).id,
          );

        const plan = yield* show("Plan", agentPageOwner(manager.id), manager.id);
        const letter = yield* show("Offer letter", agentPageOwner(chief.id), chief.id);
        const funnel = yield* show("Funnel", taskPageOwner(task.id), coder);
        yield* writePage(
          owner,
          taskPageOwner(task.id),
          { pageId: plan, title: "Plan, revised", html: "<h1>Two</h1>" },
          shownBy(coder),
        );
        yield* Database.use((db) =>
          db
            .update(taskTable)
            .set({ githubAccess: GITHUB_ACCESS.TOKEN })
            .where(eq(taskTable.id, task.id)),
        );

        const listedTo = (userId: string) =>
          Effect.map(
            Effect.all([
              taskPagesServed.read({ userId, input: task.id }),
              agentPagesServed.read({ userId, input: manager.id }),
              agentPagesServed.read({ userId, input: chief.id }),
            ]),
            (lists) => lists.map((pages) => pages.map((page) => [page.id, page.version])),
          );

        assert.deepEqual(yield* listedTo(owner), [[[funnel, 1]], [[plan, 2]], [[letter, 1]]]);
        assert.deepEqual(yield* listedTo(teammate), [[[funnel, 1]], [[plan, 2]], []]);
        assert.deepEqual(yield* listedTo(outsider), [[], [], []]);
        assert.deepEqual(yield* livePagesOf(teammate, task.id), []);
      }),
  );
});
