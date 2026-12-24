import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { pageReadableBy, reachableTask } from "@repo/database/models/workspace-store";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { Viewer } from "@repo/wire";
import { and, desc, eq, exists, type SQL, sql } from "drizzle-orm";
import { Effect, Exit, Option } from "effect";
import { SqlClient } from "effect/sql";
import type { SyncMoved } from "../sync/live-query.js";
import { liveRowsStatement } from "./live-read-binding.js";
import { admitted, LIVE_SCOPE, lostStatement } from "./live-scope.js";
import { movedPages, taskPagesRead } from "./reads/pages.js";
import { lostTask, TASK_ADMISSION_TABLES } from "./reads/task-reach.js";

const movedKeys = (ids: readonly string[]): SyncMoved => ({
  keys: () => ids,
  topics: () => [],
  named: () => [],
});

function handWrittenPages(userId: string, taskId: string, narrowed?: SQL) {
  const newest = queryBuilder
    .selectDistinctOn([taskPageVersion.pageId], {
      pageId: taskPageVersion.pageId,
      title: taskPageVersion.title,
      version: taskPageVersion.version,
      at: taskPageVersion.at,
      shownBy: taskPageVersion.shownBy,
    })
    .from(taskPageVersion)
    .where(
      and(
        eq(taskPageVersion.taskId, taskId),
        pageReadableBy(userId),
        exists(
          queryBuilder.select({ one: sql`1` }).from(task).where(reachableTask(userId, taskId)),
        ),
        narrowed,
      ),
    )
    .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
    .as("newest");

  return liveRowsStatement(
    TASK_PAGES_READ.parts.pages,
    {
      ordered: false,
      columns: {
        id: newest.pageId,
        title: newest.title,
        version: newest.version,
        shownBy: newest.shownBy,
      },
      instants: { at: newest.at },
    },
    (selection) => queryBuilder.select(selection).from(newest),
  );
}

const rowsLost = (statement: Option.Option<LiveStatement>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const { sql: text, params } = Option.getOrThrow(statement);

    return (yield* sql.unsafe(text, [...params])).length;
  });

it("a read scoped to its task is written as its hand-written form was", () => {
  const userId = "user-1";
  const id = randomUUID();
  const moved = movedKeys([id]);
  const { delta } = taskPagesRead;

  expect(taskPagesRead.statements({ userId, id })).toEqual(
    Option.map(handWrittenPages(userId, id), (pages) => ({ pages })),
  );
  expect(delta?.statements({ userId, id }, moved)).toEqual(
    Option.map(handWrittenPages(userId, id, movedPages(moved)), (pages) => ({ pages })),
  );
  expect(delta?.lost?.({ userId, id }, moved)).toEqual(lostTask(userId, id, moved));
  expect(delta?.lost?.({ userId, id }, movedKeys([randomUUID()]))).toBeUndefined();
  expect(delta?.whole).toEqual(TASK_ADMISSION_TABLES);
  expect(taskPagesRead.reads.map(({ name }) => name)).toEqual([
    "task",
    "task_page_version",
    ...TASK_ADMISSION_TABLES.map(({ name }) => name),
  ]);
});

it.layer(getTestDB())("a live read's scope", (it) => {
  it.effect("admits the member who reaches its row and is lost to anyone else", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const { id: taskId, workspaceId } = yield* startTask(owner, { name: "Flaky tests" });
      const agentId = yield* openTaskAgent(owner, workspaceId, taskId);
      const itemId = yield* openInboxItem(owner, workspaceId, taskId, agentId, false);

      for (const [scope, id] of [
        [LIVE_SCOPE.WORKSPACE, workspaceId],
        [LIVE_SCOPE.TASK, taskId],
        [LIVE_SCOPE.AGENT, agentId],
        [LIVE_SCOPE.ITEM, itemId],
      ] as const) {
        const reachedBy = (userId: string) =>
          scope.reached(Viewer.cases.Member.make({ userId }), id);

        expect(Exit.isSuccess(yield* Effect.exit(admitted(reachedBy(owner))))).toBe(true);
        expect(yield* rowsLost(lostStatement(id, reachedBy(owner)))).toBe(0);
        expect(Exit.isSuccess(yield* Effect.exit(admitted(reachedBy(stranger))))).toBe(false);
        expect(yield* rowsLost(lostStatement(id, reachedBy(stranger)))).toBe(1);
      }
    }),
  );
});
