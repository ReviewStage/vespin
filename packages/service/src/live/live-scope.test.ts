import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database, queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
import { memberQueries } from "@repo/database/core/scoped-db";
import { attachmentReadableBy } from "@repo/database/models/attachment-reach";
import { writePage } from "@repo/database/models/task-pages";
import {
  pageReadableBy,
  reachableTask,
  taskReachableBy,
} from "@repo/database/models/workspace-store";
import { attachment } from "@repo/database/schemas/attachment";
import { laterItem } from "@repo/database/schemas/later-item";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import { inboxItemSync, managerMemberSync, memberSync, taskSync } from "@repo/database/sync/tables";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { Viewer } from "@repo/wire";
import { and, desc, eq, exists, type SQL, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Effect, Exit, Option } from "effect";
import { SqlClient } from "effect/sql";
import { instantParam } from "../sync/live-param.js";
import type { SyncMoved } from "../sync/live-query.js";
import { liveRowsStatement } from "./live-read-binding.js";
import { admitted, LIVE_SCOPE, type LiveRowScope, lostStatement } from "./live-scope.js";
import { agentFollowersRead } from "./reads/agent-followers.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { agentBrowserTabsRead, taskBrowserTabsRead } from "./reads/browser-tabs.js";
import { composerDraftsRead } from "./reads/composer-drafts.js";
import { mediaCommentsRead } from "./reads/media-comments.js";
import { pageCommentsRead } from "./reads/page-comments.js";
import { agentPagesRead, movedPages, taskPagesRead } from "./reads/pages.js";
import { personPageRead } from "./reads/person-page.js";
import { taskInboxRead } from "./reads/scope-inbox.js";
import { sidebarRead } from "./reads/sidebar.js";
import { taskCommentsRead } from "./reads/task-comments.js";
import { taskHistoryRead } from "./reads/task-history.js";
import {
  agentsStatement,
  issuesStatement,
  listedAgentOf,
  liveTaskOf,
  TASK_LIST_TABLES,
  tasksStatement,
} from "./reads/task-list-statements.js";
import { taskPageRead } from "./reads/task-page.js";
import { lostReach, lostTask, TASK_ADMISSION_TABLES } from "./reads/task-reach.js";
import { taskRecordRead } from "./reads/task-record.js";
import { taskRelationsRead, taskRowsRead } from "./reads/task-rows.js";
import { taskSearchRead } from "./reads/task-search.js";
import { tasksRead } from "./reads/tasks.js";
import { viewChoicesRead } from "./reads/view-choices.js";
import { workspaceMembersRead } from "./reads/workspace-members.js";

const dialect = new PgDialect();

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
        pageReadableBy(userId),
        and(
          eq(taskPageVersion.taskId, taskId),
          exists(
            queryBuilder.select({ one: sql`1` }).from(task).where(reachableTask(userId, taskId)),
          ),
          narrowed,
        ),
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

it.each([taskRecordRead, taskHistoryRead, taskCommentsRead])(
  "$name is lost and answered whole as its task's hand-written form was",
  ({ delta, reads }) => {
    const params = { userId: "user-1", id: randomUUID(), page: "", media: "" };
    const moved = movedKeys([params.id]);

    expect(delta?.lost?.(params, moved)).toEqual(lostTask(params.userId, params.id, moved));
    expect(delta?.lost?.(params, movedKeys([randomUUID()]))).toBeUndefined();
    expect(delta?.whole).toEqual(TASK_ADMISSION_TABLES);
    expect(reads).toEqual(expect.arrayContaining([taskSync, ...TASK_ADMISSION_TABLES]));
  },
);

it("a picture's comments are lost as their hand-written form was, whatever moved", () => {
  const params = { userId: "user-1", id: randomUUID() };

  const readable = exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(attachment)
      .where(and(eq(attachment.id, params.id), attachmentReadableBy(params.userId))),
  );

  expect(mediaCommentsRead.delta?.lost?.(params, movedKeys([]))).toEqual(
    lostStatement(params.id, readable),
  );
});

it.each([
  [pageCommentsRead, ["task_page_version", "agent", "task"]],
  [mediaCommentsRead, ["attachment", "inbox_item", "agent", "task"]],
] as const)("$0.name watches every table its reach reads", ({ delta, reads }, tables) => {
  expect(delta?.whole).toEqual(TASK_ADMISSION_TABLES);
  expect(reads.map(({ name }) => name)).toEqual(
    expect.arrayContaining([...tables, ...TASK_ADMISSION_TABLES.map(({ name }) => name)]),
  );
});

it("the task list is written as its hand-written form was", () => {
  const userId = "user-1";
  const liveSince = "1000";
  const since = instantParam(liveSince);
  const reached = taskReachableBy(userId);
  const db = memberQueries(userId);

  expect(tasksRead.statements({ userId, liveSince })).toEqual(
    Option.all({
      tasks: tasksStatement(db, userId, liveTaskOf(userId, since)),
      agents: agentsStatement(db, userId, listedAgentOf(db, userId, since)),
      issues: issuesStatement(),
    }),
  );

  const parents = tasksRead.delta?.page?.parents({ userId, liveSince }).where;

  expect(parents && dialect.sqlToQuery(parents)).toEqual(
    dialect.sqlToQuery(sql`${and(reached, liveTaskOf(userId, since))}`),
  );
});

it("a read over every task a member reaches is lost by reach and asks no admission", () => {
  const userId = "user-1";
  const id = randomUUID();
  const moved: SyncMoved = { ...movedKeys([id]), topics: () => [id] };
  const listTables = new Set(TASK_LIST_TABLES);

  const lost = [
    tasksRead.delta?.lost?.({ userId, liveSince: "1000" }, moved),
    taskRowsRead.delta?.lost?.({ userId, id }, moved),
    taskRelationsRead.delta?.lost?.({ userId, id }, moved),
    taskPageRead.delta?.lost?.({ userId, workspaceId: id, beforeAt: "", beforeId: "" }, moved),
    personPageRead.delta?.lost?.({ userId, workspaceId: id, personId: userId }, moved),
  ];

  expect(lost).toEqual(lost.map(() => lostReach(userId, moved)));

  for (const read of [tasksRead, taskRowsRead, taskRelationsRead, taskPageRead, personPageRead])
    expect(read.delta?.whole).toEqual(TASK_ADMISSION_TABLES);

  for (const read of [
    tasksRead,
    taskRowsRead,
    taskRelationsRead,
    taskPageRead,
    personPageRead,
    taskSearchRead,
  ]) {
    expect(read.admit).toBeUndefined();
    expect(new Set(read.reads)).toEqual(listTables);
  }
});

it("a workspace read is admitted by membership alone and never lost by a moved row", () => {
  const params = { userId: "user-1", workspaceId: randomUUID() };
  const { admit, delta, reads } = workspaceMembersRead;

  expect(admit).toBeDefined();
  expect(delta?.lost?.(params, movedKeys([params.workspaceId]))).toBeUndefined();
  expect(workspaceMembersRead.topics(params)).toEqual([
    [TOPIC.WORKSPACE_PEOPLE, params.workspaceId],
  ]);
  expect(reads).toContain(memberSync);
});

it.each([
  [viewChoicesRead, [memberSync]],
  [composerDraftsRead, [memberSync]],
  [sidebarRead, TASK_ADMISSION_TABLES],
] as const)(
  "$0.name asks no admission and is answered whole as its own rows' gates move",
  (read, whole) => {
    expect(read.admit).toBeUndefined();
    expect(read.delta?.whole).toEqual(whole);
    expect(read.reads).toEqual(expect.arrayContaining([...whole]));
  },
);

it.each([
  [agentPagesRead, LIVE_SCOPE.AGENT],
  [agentBrowserTabsRead, LIVE_SCOPE.AGENT],
  [agentOriginRead, LIVE_SCOPE.AGENT],
  [agentFollowersRead, LIVE_SCOPE.UNTASKED_AGENT],
] as const)("$0.name asks whether its agent is still reached, whatever moved", (read, scope) => {
  const userId = "user-1";
  const id = randomUUID();
  const reached = scope.reached(Viewer.cases.Member.make({ userId }), id);
  const unreached = Option.getOrThrow(lostStatement(id, reached));

  const lost = Option.getOrThrow(
    read.delta?.lost?.({ userId, id }, movedKeys([])) ?? Option.none(),
  );

  expect(lost.sql.startsWith(unreached.sql.replace(/ where .*/su, " where "))).toBe(true);
  expect(lost.params).toEqual(expect.arrayContaining([...unreached.params]));
  expect(read.admit).toBeDefined();
  expect(read.delta?.whole).toEqual(TASK_ADMISSION_TABLES);
  expect(read.reads).toEqual(expect.arrayContaining([...scope.rows, ...TASK_ADMISSION_TABLES]));
});

it("a task's browser tabs are lost as its task moves or an agent may have left it", () => {
  const params = { userId: "user-1", id: randomUUID() };
  const lost = taskBrowserTabsRead.delta?.lost;
  const left: SyncMoved = { ...movedKeys([]), topics: () => [randomUUID()] };

  expect(lost?.(params, movedKeys([]))).toBeUndefined();
  expect(lost?.(params, movedKeys([params.id]))).toEqual(
    lostTask(params.userId, params.id, movedKeys([params.id])),
  );
  expect(lost?.(params, left)).toBeDefined();
});

it("only a member's own viewer reaches the rows of an account", () => {
  const { Member, Agent, System } = Viewer.cases;
  const userId = "user-1";
  const scope = { taskId: null, repository: null };

  const side = {
    soleReader: null,
    seesPrivate: false,
    onPrivateSide: false,
    privateManagerId: null,
  };

  const written = (viewer: Viewer) => dialect.sqlToQuery(selfScope(viewer, laterItem.userId));
  const own = dialect.sqlToQuery(eq(laterItem.userId, userId));

  expect(written(Member.make({ userId }))).toEqual(own);
  expect(written(System.make({ job: "sweep" })).sql).toBe("false");
  expect(written(Agent.make({ userId, agentId: randomUUID(), scope, side })).sql).toContain(
    "false",
  );
});

it("a task's inbox is lost when an item moves, not when its task does, and whole on a Manager's members alone", () => {
  const params = { userId: "user-1", id: randomUUID() };

  const movedIn = (moved: typeof taskSync | typeof inboxItemSync): SyncMoved => ({
    ...movedKeys([]),
    keys: (table) => (table === moved ? [params.id] : []),
  });

  expect(taskInboxRead.delta?.lost?.(params, movedIn(taskSync))).toBeUndefined();
  expect(taskInboxRead.delta?.lost?.(params, movedIn(inboxItemSync))).toBeDefined();
  expect(taskInboxRead.delta?.whole).toEqual([managerMemberSync]);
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
      const { id: managerId } = yield* openManagerAgent(owner, workspaceId);

      const page = yield* writePage(
        owner,
        taskPageOwner(taskId),
        { title: "Rollout", html: "<p>Three steps.</p>" },
        { kind: PAGE_SHOWER.AGENT, agentId },
      );

      const [file] = yield* Database.use((db) =>
        db
          .insert(attachment)
          .values({
            organizationId: workspaceId,
            taskId,
            contentType: "image/png",
            blobKey: "attachments/live-scope-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id }),
      );

      for (const [scope, id] of [
        [LIVE_SCOPE.WORKSPACE, workspaceId],
        [LIVE_SCOPE.TASK, taskId],
        [LIVE_SCOPE.AGENT, agentId],
        [LIVE_SCOPE.UNTASKED_AGENT, managerId],
        [LIVE_SCOPE.MANAGER, managerId],
        [LIVE_SCOPE.ITEM, itemId],
        [LIVE_SCOPE.PAGE, Option.getOrThrow(page).id],
        [LIVE_SCOPE.ATTACHMENT, Option.getOrThrow(Option.fromUndefinedOr(file)).id],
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

  it.effect("refuses an agent whose task GitHub keeps from the member, and one on any task", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const { id: taskId, workspaceId } = yield* startTask(owner, { name: "Flaky tests" });
      yield* joinWorkspace(workspaceId, teammate);
      const agentId = yield* openTaskAgent(owner, workspaceId, taskId);

      const admits = (scope: LiveRowScope, userId: string) =>
        Effect.map(
          Effect.exit(admitted(scope.reached(Viewer.cases.Member.make({ userId }), agentId))),
          Exit.isSuccess,
        );

      expect(yield* admits(LIVE_SCOPE.UNTASKED_AGENT, owner)).toBe(false);
      expect(yield* admits(LIVE_SCOPE.MANAGER, owner)).toBe(false);
      expect(yield* admits(LIVE_SCOPE.AGENT, teammate)).toBe(true);

      yield* Database.use((db) =>
        db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
          .where(eq(task.id, taskId)),
      );

      expect(yield* admits(LIVE_SCOPE.AGENT, owner)).toBe(true);
      expect(yield* admits(LIVE_SCOPE.AGENT, teammate)).toBe(false);
    }),
  );
});
