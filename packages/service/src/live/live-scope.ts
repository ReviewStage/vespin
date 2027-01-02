import { type LiveStatement, liveStatementOf } from "@repo/database/core/live-statement";
import {
  Database,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import {
  agentScope,
  attachmentScope,
  automationScope,
  itemScope,
  pageScope,
  taskScope,
  workspaceScope,
} from "@repo/database/core/scope";
import type { ViewerReach } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { inboxItem } from "@repo/database/schemas/inbox";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import type { SyncTable } from "@repo/database/sync/sync-table";
import {
  agentSync,
  attachmentSync,
  automationSync,
  inboxItemSync,
  managerEveryoneSync,
  managerMemberSync,
  memberSync,
  taskPageVersionSync,
  taskSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { Viewer } from "@repo/wire";
import { and, eq, exists, isNull, not, notExists, or, type SQL, sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { SyncMoved } from "../sync/live-query.js";
import { lostReach, TASK_ADMISSION_TABLES } from "./reads/task-reach.js";

interface ScopeTables {
  readonly rows: readonly SyncTable[];
  readonly admission: readonly SyncTable[];
}

export interface LiveRowScope<Reached = SQL> extends ScopeTables {
  reached(viewer: Viewer, id: string, reach?: ViewerReach): Reached & SQL;
  mayLose(id: string, moved: SyncMoved): boolean;
}

export interface LiveHome {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly taskId: string | null;
}

type LiveHomeRead = Effect.Effect<Option.Option<LiveHome>, StoreFailure, DatabaseServices>;

export interface LiveHomeScope extends LiveRowScope {
  home(id: string, reached: SQL): LiveHomeRead;
}

export interface LiveListScope<Reached = SQL> extends ScopeTables {
  reached(viewer: Viewer, reach?: ViewerReach): Reached;
  lost(userId: string, moved: SyncMoved): Option.Option<LiveStatement> | undefined;
}

function lostItems(_userId: string, moved: SyncMoved) {
  const keys = moved.keys(inboxItemSync, inboxItem.id);

  if (keys.length === 0) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`moved.id`.as("id") })
      .from(sql`jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) as moved(id)`)
      .where(
        notExists(
          queryBuilder
            .select({ one: inboxItem.id })
            .from(inboxItem)
            .where(sql`${inboxItem.id} = moved.id::uuid`),
        ),
      ),
  );
}

const ONE = { one: sql`1` };

const ONE_ROW = sql`(select 1) as "one"`;

function throughItsTask(viewer: Viewer, reach?: ViewerReach): SQL | undefined {
  const taskReached = exists(
    queryBuilder
      .select(ONE)
      .from(task)
      .where(and(eq(task.id, agentTable.taskId), taskScope(viewer, reach))),
  );

  return or(isNull(agentTable.taskId), taskReached);
}

function managersReached(viewer: Viewer, reach?: ViewerReach): SQL {
  return (
    and(
      eq(agentTable.kind, AGENT_KIND.MANAGER),
      agentScope(viewer, reach),
      throughItsTask(viewer, reach),
    ) ?? sql`false`
  );
}

function agentReached(viewer: Viewer, id: string, reach?: ViewerReach, also?: SQL): SQL {
  return exists(
    queryBuilder
      .select(ONE)
      .from(agentTable)
      .where(
        and(eq(agentTable.id, id), also, agentScope(viewer, reach), throughItsTask(viewer, reach)),
      ),
  );
}

function managerHome(id: string, reached: SQL): LiveHomeRead {
  const home = Database.use((db) =>
    db
      .select({
        workspaceId: agentTable.organizationId,
        agentId: agentTable.id,
        taskId: agentTable.taskId,
      })
      .from(agentTable)
      .where(and(eq(agentTable.id, id), reached)),
  );

  return Effect.map(home, ([row]) => Option.fromUndefinedOr(row));
}

function itemHome(id: string, reached: SQL): LiveHomeRead {
  const home = Database.use((db) =>
    db
      .select({
        workspaceId: inboxItem.organizationId,
        agentId: inboxItem.agentId,
        taskId: inboxItem.taskId,
      })
      .from(inboxItem)
      .where(and(eq(inboxItem.id, id), reached)),
  );

  return Effect.map(home, ([row]) => Option.fromUndefinedOr(row));
}

export const LIVE_SCOPE = {
  WORKSPACE: {
    rows: [],
    admission: [memberSync],
    reached: workspaceScope,
    mayLose: () => false,
  },
  TASK: {
    rows: [taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string, reach?: ViewerReach) =>
      exists(
        queryBuilder
          .select(ONE)
          .from(task)
          .where(and(eq(task.id, id), taskScope(viewer, reach))),
      ),
    mayLose: (id, moved) => moved.keys(taskSync, task.id).includes(id),
  },
  AGENT: {
    rows: [agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string, reach?: ViewerReach) => agentReached(viewer, id, reach),
    mayLose: () => true,
  },
  UNTASKED_AGENT: {
    rows: [agentSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string, reach?: ViewerReach) =>
      agentReached(viewer, id, reach, isNull(agentTable.taskId)),
    mayLose: () => true,
  },
  MANAGER: {
    rows: [agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string, reach?: ViewerReach) =>
      agentReached(viewer, id, reach, eq(agentTable.kind, AGENT_KIND.MANAGER)),
    mayLose: (id, moved) => moved.keys(agentSync, agentTable.id).includes(id),
    home: managerHome,
  },
  ITEM: {
    rows: [inboxItemSync, agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string, reach?: ViewerReach) =>
      exists(
        queryBuilder
          .select(ONE)
          .from(inboxItem)
          .where(and(eq(inboxItem.id, id), itemScope(viewer, reach))),
      ),
    mayLose: (id, moved) =>
      moved.keys(inboxItemSync, inboxItem.id).includes(id) ||
      moved.keys(agentSync, agentTable.id).length > 0 ||
      moved.keys(taskSync, task.id).length > 0,
    home: itemHome,
  },
  PAGE: {
    rows: [taskPageVersionSync, agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string, reach?: ViewerReach) =>
      exists(
        queryBuilder
          .select(ONE)
          .from(taskPageVersion)
          .where(and(eq(taskPageVersion.pageId, id), pageScope(viewer, reach))),
      ),
    mayLose: () => true,
  },
  ATTACHMENT: {
    rows: [attachmentSync, inboxItemSync, agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: (viewer: Viewer, id: string) =>
      exists(
        queryBuilder
          .select(ONE)
          .from(attachment)
          .where(and(eq(attachment.id, id), attachmentScope(viewer))),
      ),
    mayLose: () => true,
  },
  TASKS: {
    rows: [taskSync, agentSync],
    admission: TASK_ADMISSION_TABLES,
    reached: taskScope,
    lost: lostReach,
  },
  MANAGERS: {
    rows: [agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: managersReached,
    lost: lostReach,
  },
  ITEMS: {
    rows: [inboxItemSync, agentSync, taskSync],
    admission: TASK_ADMISSION_TABLES,
    reached: itemScope,
    lost: lostItems,
  },
  TASK_ITEMS: {
    rows: [inboxItemSync, agentSync, taskSync],
    admission: [managerEveryoneSync, managerMemberSync],
    reached: itemScope,
    lost: lostItems,
  },
  AUTOMATIONS: {
    rows: [automationSync],
    admission: TASK_ADMISSION_TABLES,
    reached: automationScope,
    lost: () => undefined,
  },
  SELF: {
    rows: [],
    admission: [],
    reached: (viewer: Viewer) => viewer,
    lost: () => undefined,
  },
} as const satisfies Readonly<
  Record<string, LiveRowScope | LiveHomeScope | LiveListScope | LiveListScope<Viewer>>
>;

export function admitted(reached: SQL) {
  return Effect.flatMap(
    hostedStoreOrUnavailable(Database.use((db) => db.select(ONE).from(ONE_ROW).where(reached))),
    (rows) => (rows.length === 0 ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND) : Effect.void),
  );
}

export function lostStatement(id: string, reached: SQL | undefined, also?: SQL) {
  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${id}::text` })
      .from(ONE_ROW)
      .where(or(reached === undefined ? undefined : not(reached), also)),
  );
}
