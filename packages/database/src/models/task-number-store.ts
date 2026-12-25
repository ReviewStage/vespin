import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { organization } from "../schemas/auth.js";
import { task, taskNumberForward } from "../schemas/task.js";
import { workspaceIdOfSlug } from "./workspace-slug-store.js";
import { reachesWorkspace, type WorkspaceStoreEffect } from "./workspace-store.js";

const TaskNumberSchema = Schema.Struct({
  db: MemberDatabaseSchema,
  organizationId: Schema.String,
  number: Schema.Number,
});

const TaskIdSchema = Schema.Struct({ id: Schema.String });

function memberWorkspaceOfStep(
  db: MemberDatabase,
  step: string,
): WorkspaceStoreEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const bySlug = yield* workspaceIdOfSlug(db.userId, step);

    if (Option.isSome(bySlug)) return bySlug;

    return (yield* reachesWorkspace(db, step)) ? Option.some(step) : Option.none();
  });
}

const findNumberedTask = SqlSchema.findOneOption({
  Request: TaskNumberSchema,
  Result: TaskIdSchema,
  execute: ({ db, organizationId, number }) =>
    db
      .selectTasks(
        { id: task.id },
        and(eq(task.organizationId, organizationId), eq(task.number, number)),
      )
      .limit(1),
});

const findForwardedTask = SqlSchema.findOneOption({
  Request: TaskNumberSchema,
  Result: TaskIdSchema,
  execute: ({ db, organizationId, number }) =>
    db
      .selectTasks(
        { id: task.id },
        and(
          eq(taskNumberForward.organizationId, organizationId),
          eq(taskNumberForward.number, number),
        ),
      )
      .innerJoin(taskNumberForward, eq(taskNumberForward.taskId, task.id))
      .limit(1),
});

const findAgentTaskKey = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  Result: Schema.Struct({ slug: Schema.String, number: Schema.Number }),
  execute: ({ db, agentId }) =>
    db
      .selectTasks({ slug: organization.slug, number: task.number }, eq(agentTable.id, agentId))
      .innerJoin(agentTable, eq(agentTable.taskId, task.id))
      .innerJoin(organization, eq(organization.id, task.organizationId))
      .limit(1),
});

const findTaskAgentIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (taskId) =>
    Database.use((db) =>
      db.select({ id: agentTable.id }).from(agentTable).where(eq(agentTable.taskId, taskId)),
    ),
});

const insertForward = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    number: Schema.Number,
    taskId: Schema.String,
  }),
  execute: (left) =>
    Database.use((db) => db.insert(taskNumberForward).values(left).onConflictDoNothing()),
});

export function forwardTaskNumber(left: {
  readonly organizationId: string;
  readonly number: number;
  readonly taskId: string;
}): WorkspaceStoreEffect<void> {
  return insertForward(left);
}

export function taskIdOfNumber(
  db: MemberDatabase,
  workspaceStep: string,
  number: number,
): WorkspaceStoreEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const workspace = yield* memberWorkspaceOfStep(db, workspaceStep);

    if (Option.isNone(workspace)) return Option.none();
    const asked = { db, organizationId: workspace.value, number };
    const held = yield* findNumberedTask(asked);
    const found = Option.isSome(held) ? held : yield* findForwardedTask(asked);

    return Option.map(found, (row) => row.id);
  });
}

export function taskKeyOfAgent(
  db: MemberDatabase,
  keyedAgentId: string,
): WorkspaceStoreEffect<Option.Option<{ readonly slug: string; readonly number: number }>> {
  return findAgentTaskKey({ db, agentId: keyedAgentId });
}

export function agentIdOfTaskNumber(
  db: MemberDatabase,
  workspaceStep: string,
  number: number,
  idHead: string,
): WorkspaceStoreEffect<Option.Option<string>> {
  return Effect.gen(function* () {
    const taskId = yield* taskIdOfNumber(db, workspaceStep, number);

    if (Option.isNone(taskId)) return Option.none();
    const head = idHead.toLowerCase();

    const matched = (yield* findTaskAgentIds(taskId.value)).filter((row) =>
      row.id.toLowerCase().startsWith(head),
    );

    const [only] = matched;

    return matched.length === 1 && only !== undefined ? Option.some(only.id) : Option.none();
  });
}
