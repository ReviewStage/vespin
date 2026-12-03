import { randomUUID } from "node:crypto";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  PAGE_OWNER,
  PAGE_SHOWER,
  type PageLine,
  type PageOwner,
  type PageShower,
  type PageVersion,
  type PageWrite,
  pageShowerSchema,
  pageWriteSchema,
} from "@repo/features/page-wire";
import { and, desc, eq, exists, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect } from "./task-store.js";
import { agentReachableBy, reachableTask, taskReachableBy } from "./workspace-store.js";

/**
 * task-pages.ts -- the pages shown on a task or by a Manager: write a page or its next version as who showed it, list an owner's pages, and read one version, by its owner or by the page's id alone.
 *
 * A page stands on a task, whose pages any agent on it and the brain write,
 * or on a Manager, which stands on no task and shows its pages in its chat.
 * A write is a page's next version, taken under the owner row's own lock, so
 * two writes of one page never take one number and an owner deleted
 * meanwhile reads as gone rather than written back into being. Every
 * statement names the account beside the owner and gates on the owner's rule
 * of who may read it: a task's (`taskReachableBy`), so a member reads and
 * writes the pages a teammate's agent wrote, and a task the account does not
 * reach reads and writes as no task, exactly as in `task-store.ts`; a
 * Manager's as its chat's (`agentReachableBy`), so a Manager's pages are read
 * by exactly the members who may open it. A
 * version a coding agent showed names it in `agent_id`. A write is read against the
 * wire's own bounds before it touches a row, so nothing is stored that the
 * desktop could not read back. Pages written in the same millisecond list in
 * no particular order between them.
 */

const PageOwnerSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal(PAGE_OWNER.TASK), taskId: Schema.String }),
  Schema.Struct({ kind: Schema.Literal(PAGE_OWNER.MANAGER), managerId: Schema.String }),
]);

const OwnerKeySchema = Schema.Struct({ userId: Schema.String, owner: PageOwnerSchema });

const PageLineRowSchema = Schema.Struct({
  pageId: Schema.String,
  title: Schema.String,
  version: Schema.Number,
  at: InstantColumnSchema,
  shownBy: Schema.NullOr(pageShowerSchema),
});

const PAGE_LINE_COLUMNS = {
  pageId: taskPageVersion.pageId,
  title: taskPageVersion.title,
  version: taskPageVersion.version,
  at: taskPageVersion.at,
  shownBy: taskPageVersion.shownBy,
};

/** The versions that stand on the owner, by its column. */
function ownedBy(owner: PageOwner): SQL {
  return owner.kind === PAGE_OWNER.TASK
    ? eq(taskPageVersion.taskId, owner.taskId)
    : eq(taskPageVersion.managerId, owner.managerId);
}

/** The condition that the Manager row a statement reads is one the account reaches, as its chat is read. */
function managerReachableBy(userId: string): SQL {
  return sql`(${eq(agentTable.kind, AGENT_KIND.MANAGER)} and ${agentReachableBy(userId)})`;
}

/** The task's id under its row's lock until the transaction ends; nothing where the account reaches no such task. */
const lockTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db.select({ id: task.id }).from(task).where(reachableTask(userId, taskId)).for("update"),
    ),
});

/** The Manager's id under its row's lock until the transaction ends, as a write to its chat takes it; nothing where the account reaches no such Manager. */
const lockManager = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, managerId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, managerId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, managerId), managerReachableBy(userId)))
        .for("no key update", { of: agentTable }),
    ),
});

/** The owner's row under its lock, as `lockTask` or `lockManager` takes it. */
function lockOwner(userId: string, owner: PageOwner) {
  return owner.kind === PAGE_OWNER.TASK
    ? lockTask({ userId, taskId: owner.taskId })
    : lockManager({ userId, managerId: owner.managerId });
}

/**
 * The condition that the version a statement reads stands on an owner the
 * account reaches: a task by the task's rule of who may read it, or a
 * Manager by its chat's.
 */
function reachedBy(userId: string): SQL {
  const onTask = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, taskPageVersion.taskId), taskReachableBy(userId))),
  );

  const onManager = exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, taskPageVersion.managerId), managerReachableBy(userId))),
  );

  return sql`(${onTask} or ${onManager})`;
}

/** The newest version's number of one page of the owner; nothing where the owner has no such page. */
const findNewestVersion = SqlSchema.findOneOption({
  Request: Schema.Struct({ owner: OwnerKeySchema.fields.owner, pageId: Schema.String }),
  Result: Schema.Struct({ version: Schema.Number }),
  execute: ({ owner, pageId }) =>
    Database.use((db) =>
      db
        .select({ version: taskPageVersion.version })
        .from(taskPageVersion)
        .where(and(ownedBy(owner), eq(taskPageVersion.pageId, pageId)))
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

const insertVersion = SqlSchema.findOne({
  Request: Schema.Struct({
    taskId: Schema.NullOr(Schema.String),
    managerId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
    pageId: Schema.String,
    version: Schema.Number,
    title: Schema.String,
    html: Schema.String,
    shownBy: pageShowerSchema,
    at: Schema.Date,
  }),
  Result: PageLineRowSchema,
  execute: (row) =>
    Database.use((db) => db.insert(taskPageVersion).values(row).returning(PAGE_LINE_COLUMNS)),
});

/** Each page of the owner by its newest version, the most recently written first. */
const findPageLines = SqlSchema.findAll({
  Request: OwnerKeySchema,
  Result: PageLineRowSchema,
  execute: ({ userId, owner }) => {
    // Note that the newest versions are picked first and ordered after, because `distinct on` must lead the ordering.
    const newest = queryBuilder
      .selectDistinctOn([taskPageVersion.pageId], PAGE_LINE_COLUMNS)
      .from(taskPageVersion)
      .where(and(ownedBy(owner), reachedBy(userId)))
      .orderBy(taskPageVersion.pageId, desc(taskPageVersion.version))
      .as("newest");

    return Database.use((db) => db.select().from(newest).orderBy(desc(newest.at), newest.pageId));
  },
});

const findVersion = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...OwnerKeySchema.fields,
    pageId: Schema.String,
    version: Schema.Number,
  }),
  Result: Schema.Struct({ ...PageLineRowSchema.fields, html: Schema.String }),
  execute: ({ userId, owner, pageId, version }) =>
    Database.use((db) =>
      db
        .select({ ...PAGE_LINE_COLUMNS, html: taskPageVersion.html })
        .from(taskPageVersion)
        .where(
          and(
            ownedBy(owner),
            reachedBy(userId),
            eq(taskPageVersion.pageId, pageId),
            eq(taskPageVersion.version, version),
          ),
        )
        .limit(1),
    ),
});

/** A version of a page found by the page's id alone, its newest where none is named, with the owner it stands on, gated on the owner's rule of who may read it. */
const findPageById = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    pageId: Schema.String,
    version: Schema.NullOr(Schema.Number),
  }),
  Result: Schema.Struct({
    ...PageLineRowSchema.fields,
    html: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    managerId: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, pageId, version }) =>
    Database.use((db) =>
      db
        .select({
          ...PAGE_LINE_COLUMNS,
          html: taskPageVersion.html,
          taskId: taskPageVersion.taskId,
          managerId: taskPageVersion.managerId,
        })
        .from(taskPageVersion)
        .where(
          and(
            eq(taskPageVersion.pageId, pageId),
            reachedBy(userId),
            version === null ? undefined : eq(taskPageVersion.version, version),
          ),
        )
        .orderBy(desc(taskPageVersion.version))
        .limit(1),
    ),
});

function lineOf(row: typeof PageLineRowSchema.Type): PageLine {
  return {
    id: row.pageId,
    title: row.title,
    version: row.version,
    at: row.at.getTime(),
    ...(row.shownBy === null ? undefined : { shownBy: row.shownBy }),
  };
}

/** The agent a version is written as shown by; none for one the brain showed. */
function agentOf(shownBy: PageShower): string | null {
  return shownBy.kind === PAGE_SHOWER.AGENT ? shownBy.agentId : null;
}

/**
 * Writes the page's next version, or a new page's first where the write
 * names none, on the owner, as shown by `shownBy`; the page as it now
 * stands. Nothing where the owner is no task the account reaches, or the
 * task holds no such page, and a schema failure, with nothing written, for
 * a write past the wire's bounds.
 */
export function writePage(
  userId: string,
  owner: PageOwner,
  write: PageWrite,
  shownBy: PageShower,
): TaskStoreEffect<Option.Option<PageLine>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const admitted = yield* Schema.decodeUnknownEffect(pageWriteSchema)(write);
        const locked = yield* lockOwner(userId, owner);

        if (Option.isNone(locked)) return Option.none<PageLine>();

        const newest =
          admitted.pageId === undefined
            ? Option.some({ version: 0 })
            : yield* findNewestVersion({ owner, pageId: admitted.pageId });

        if (Option.isNone(newest)) return Option.none<PageLine>();
        const at = yield* DateTime.nowAsDate;

        // An insert that returned no row is the database breaking its own contract, not an outcome.
        const row = yield* insertVersion({
          taskId: owner.kind === PAGE_OWNER.TASK ? owner.taskId : null,
          managerId: owner.kind === PAGE_OWNER.MANAGER ? owner.managerId : null,
          agentId: agentOf(shownBy),
          pageId: admitted.pageId ?? randomUUID(),
          version: newest.value.version + 1,
          title: admitted.title,
          html: admitted.html,
          shownBy,
          at,
        }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

        return Option.some(lineOf(row));
      }),
    ),
  );
}

/** The owner's pages, each by its newest version, the most recently written first; none where the account reaches no such owner. */
export function listPages(userId: string, owner: PageOwner): TaskStoreEffect<readonly PageLine[]> {
  return Effect.map(findPageLines({ userId, owner }), (rows) => rows.map(lineOf));
}

/** One version of one page of the owner, with its HTML; nothing where the account reaches no such owner, page, or version. */
export function readPageVersion(
  userId: string,
  owner: PageOwner,
  pageId: string,
  version: number,
): TaskStoreEffect<Option.Option<PageVersion>> {
  return Effect.map(
    findVersion({ userId, owner, pageId, version }),
    Option.map((row) => ({ ...lineOf(row), html: row.html })),
  );
}

/** A page read by its id alone: the owner it stands on, the version asked for, and the newest version there is. */
export interface FoundPage {
  readonly owner: PageOwner;
  readonly page: PageVersion;
  readonly newestVersion: number;
}

/** The owner a version's row names, its task or its Manager; exactly one stands (`task_page_version_owner`). */
function ownerOfRow(row: {
  readonly taskId: string | null;
  readonly managerId: string | null;
}): Option.Option<PageOwner> {
  if (row.taskId !== null) return Option.some({ kind: PAGE_OWNER.TASK, taskId: row.taskId });

  return row.managerId === null
    ? Option.none()
    : Option.some({ kind: PAGE_OWNER.MANAGER, managerId: row.managerId });
}

/**
 * One version of the page by the page's id alone, the newest where none is
 * named, with the owner it stands on and its newest version; nothing where
 * the account reaches no owner holding such a page or version.
 */
export function readPageById(
  userId: string,
  pageId: string,
  version: number | undefined,
): TaskStoreEffect<Option.Option<FoundPage>> {
  return Effect.gen(function* () {
    const found = yield* findPageById({ userId, pageId, version: version ?? null });

    if (Option.isNone(found)) return Option.none();
    const { taskId, managerId, html, ...line } = found.value;
    const owner = ownerOfRow({ taskId, managerId });

    if (Option.isNone(owner)) return Option.none();
    const newest = yield* findNewestVersion({ owner: owner.value, pageId });

    return Option.some({
      owner: owner.value,
      page: { ...lineOf(line), html },
      newestVersion: Option.match(newest, {
        onNone: () => line.version,
        onSome: (row) => row.version,
      }),
    });
  });
}
