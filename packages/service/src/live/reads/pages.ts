import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import type { ScopedQueries } from "@repo/database/core/scoped-db";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { TOPIC } from "@repo/database/sync/notification";
import { taskPageVersionSync } from "@repo/database/sync/tables";
import { AGENT_PAGES_READ, pageLineOf, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { Viewer } from "@repo/wire";
import { and, desc, eq, isNull, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE, type LiveRowScope } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

const NEWEST_COLUMNS = {
  pageId: taskPageVersion.pageId,
  title: taskPageVersion.title,
  version: taskPageVersion.version,
  at: taskPageVersion.createdAt,
  shownBy: taskPageVersion.shownBy,
};

function pagesStatement(db: ScopedQueries, ordered: boolean, ...listed: readonly SQL[]) {
  const newest = db
    .selectNewestPages(NEWEST_COLUMNS, and(...listed))
    .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
    .as("newest");

  return liveRowsStatement(
    TASK_PAGES_READ.parts.pages,
    {
      ordered,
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

export function movedPages(moved: SyncMoved): SQL {
  const versions = queryBuilder
    .select({ pageId: taskPageVersion.pageId })
    .from(taskPageVersion)
    .where(liveKeysIn(taskPageVersion.id, moved.keys(taskPageVersionSync, taskPageVersion.id)));

  return sql`${taskPageVersion.pageId} in (${versions})`;
}

function pagesSelect(ofHome: (id: string) => readonly SQL[], home: LiveRowScope) {
  return (db: ScopedQueries, { userId, input: id, moved }: ServeArgs<string>) =>
    (ordered: boolean) => ({
      pages: pagesStatement(
        db,
        ordered,
        ...ofHome(id),
        ...(ordered ? [] : [home.reached(Viewer.cases.Member.make({ userId }), id)]),
        ...(moved === undefined ? [] : [movedPages(moved)]),
      ),
    });
}

const pagesAnswer = ({ pages }: typeof TASK_PAGES_READ.rows.Type) => pages.map(pageLineOf);

export const taskPagesServed = serveRows(
  TASK_PAGES_READ,
  pagesSelect((id) => [eq(taskPageVersion.taskId, id)], LIVE_SCOPE.TASK),
  {
    scope: { of: LIVE_SCOPE.TASK, id: "id" },
    reads: [taskPageVersionSync],
    topics: ({ userId, id }) => [
      [TOPIC.TASK, id],
      [TOPIC.ACCOUNT, userId],
    ],
    delta: { anyTopic: [], own: {} },
    input: ({ id }) => id,
    answer: pagesAnswer,
  },
);

export const taskPagesRead = taskPagesServed.live;

export const agentPagesServed = serveRows(
  AGENT_PAGES_READ,
  pagesSelect(
    (id) => [isNull(taskPageVersion.taskId), eq(taskPageVersion.agentId, id)],
    LIVE_SCOPE.AGENT,
  ),
  {
    scope: { of: LIVE_SCOPE.AGENT, id: "id" },
    reads: [taskPageVersionSync],
    topics: ({ userId, id }) => [
      [TOPIC.AGENT, id],
      [TOPIC.ACCOUNT, userId],
    ],
    delta: { anyTopic: [], own: {} },
    input: ({ id }) => id,
    answer: pagesAnswer,
  },
);

export const agentPagesRead = agentPagesServed.live;
