import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { PAGE_OWNER, PAGE_SHOWER } from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { descriptionCommentThread } from "../../schemas/attachment.js";
import { page } from "../../schemas/page.js";
import { taskPageVersion } from "../../schemas/task-page.js";
import {
  createTask,
  getTestDB,
  migrationStatements,
  openAccount,
  openManagerAgent,
  openWorkspace,
  updateTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { deleteWorkspaceRows } from "../organization-store.js";
import { writePage } from "../task-pages.js";

const MIGRATIONS = ["20261231034942_page", "20261231034951_page_keys_validate"];

const FIRST_AT = new Date("2026-12-10T12:00:00.000Z");

const SECOND_AT = new Date("2026-12-11T12:00:00.000Z");

function version(
  organizationId: string,
  taskId: string | null,
  pageId: string,
  number: number,
  at: Date,
): typeof taskPageVersion.$inferInsert {
  return {
    organizationId,
    taskId,
    pageId,
    version: number,
    title: "Plan",
    html: "<h1>Plan</h1>",
    at,
  };
}

function threadOn(
  workspaceId: string,
  pageId: string,
): typeof descriptionCommentThread.$inferInsert {
  return {
    workspaceId,
    pageId,
    pageVersion: 1,
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote: "Plan",
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    revision: 0,
    createdAt: FIRST_AT,
    updatedAt: FIRST_AT,
  };
}

const pageRow = (pageId: string) =>
  Database.use((db) => db.select().from(page).where(eq(page.id, pageId)));

it.layer(getTestDB())("the page migrations", (it) => {
  it.effect("give every page a row, under the previous release's writes too", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const elsewhere = yield* openWorkspace(owner);
      const { id: taskId } = yield* createTask(owner, { organizationId: workspace });
      const onTask = randomUUID();
      const onNoTask = randomUUID();
      const later = randomUUID();
      const gone = randomUUID();

      yield* client`drop trigger "page_from_version" on "task_page_version"`;
      yield* client`drop function "page_from_version"`;
      yield* client`drop table "page" cascade`;
      yield* db
        .insert(taskPageVersion)
        .values([
          version(workspace, taskId, onTask, 1, FIRST_AT),
          version(workspace, taskId, onTask, 2, SECOND_AT),
          version(workspace, null, onNoTask, 1, FIRST_AT),
        ]);
      yield* db
        .insert(descriptionCommentThread)
        .values([threadOn(workspace, onNoTask), threadOn(workspace, gone)]);

      const statements = yield* Effect.forEach(MIGRATIONS, migrationStatements);
      yield* Effect.forEach(statements.flat(), (statement) => client.unsafe(statement));

      expect(yield* pageRow(onTask)).toEqual([
        { id: onTask, organizationId: workspace, taskId, createdAt: FIRST_AT },
      ]);
      expect(yield* pageRow(onNoTask)).toEqual([
        { id: onNoTask, organizationId: workspace, taskId: null, createdAt: FIRST_AT },
      ]);

      const kept = yield* db
        .select({ pageId: descriptionCommentThread.pageId })
        .from(descriptionCommentThread);

      expect(kept).toEqual([{ pageId: onNoTask }]);

      yield* db.insert(taskPageVersion).values(version(workspace, taskId, later, 1, SECOND_AT));
      yield* client`update "task_page_version" set "workspace_id" = ${elsewhere} where "task_id" = ${taskId}`;

      expect(yield* pageRow(later)).toEqual([
        { id: later, organizationId: elsewhere, taskId, createdAt: SECOND_AT },
      ]);
      expect((yield* pageRow(onTask))[0]?.organizationId).toBe(elsewhere);

      yield* db.delete(page).where(eq(page.id, onNoTask));

      const threads = yield* db
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .where(eq(descriptionCommentThread.pageId, onNoTask));

      expect(threads).toEqual([]);

      const orphan = yield* Effect.exit(
        db.insert(descriptionCommentThread).values(threadOn(workspace, randomUUID())),
      );

      expect(orphan._tag).toBe("Failure");
    }),
  );
});

it.layer(getTestDB())("a page's row, once the previous release's trigger is dropped", (it) => {
  it.effect("is written with the first version and moves with its task", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const elsewhere = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspace);
      const { id: taskId } = yield* createTask(owner, { organizationId: workspace });
      const shownBy = { kind: PAGE_SHOWER.AGENT, agentId: manager.id };
      const words = { title: "Plan", html: "<h1>Plan</h1>" };

      yield* client`drop trigger "page_from_version" on "task_page_version"`;

      const onTask = Option.getOrThrow(
        yield* writePage(owner, { kind: PAGE_OWNER.TASK, taskId }, words, shownBy),
      );

      const onAgent = Option.getOrThrow(
        yield* writePage(owner, { kind: PAGE_OWNER.AGENT, agentId: manager.id }, words, shownBy),
      );

      expect(yield* pageRow(onTask.id)).toMatchObject([{ organizationId: workspace, taskId }]);
      expect(yield* pageRow(onAgent.id)).toMatchObject([
        { organizationId: workspace, taskId: null },
      ]);

      yield* updateTask(owner, taskId, { organizationId: elsewhere });
      yield* deleteWorkspaceRows(yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER));

      expect(yield* pageRow(onTask.id)).toMatchObject([{ organizationId: elsewhere, taskId }]);
      expect(yield* pageRow(onAgent.id)).toEqual([]);
    }),
  );
});
