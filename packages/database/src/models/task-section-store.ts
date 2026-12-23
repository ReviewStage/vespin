import {
  type AgentSectionEntry,
  sectionsAtCap,
  TASK_SECTION_WRITE,
  type TaskSection,
  type TaskSectionEntry,
  type TaskSections,
  type TaskSectionsWritten,
  type TaskSectionWrite,
  taskSectionIconSchema,
} from "@repo/features/task-section-wire";
import { and, asc, count, eq, ne, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { task } from "../schemas/task.js";
import { agentSectionEntry, taskSection, taskSectionEntry } from "../schemas/task-section.js";
import { lockAccount } from "./account-store.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";
import {
  agentVisibleTo,
  isWorkspaceMember,
  taskReachableBy,
  workspaceReachableBy,
} from "./workspace-store.js";
import { writeReceiptKept } from "./write-receipts.js";

const SectionRowSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  title: Schema.String,
  icon: Schema.NullOr(taskSectionIconSchema),
  position: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
});

type SectionRow = typeof SectionRowSchema.Type;

export const SECTION_ENTRY_KIND = { TASK: "task", AGENT: "agent" } as const;

export type SectionEntryKind = (typeof SECTION_ENTRY_KIND)[keyof typeof SECTION_ENTRY_KIND];

const EntryKindSchema = Schema.Literals(Object.values(SECTION_ENTRY_KIND));

interface EntryKindSpec {
  readonly entry: PgTable;
  readonly subjectId: PgColumn;
  readonly subjectKey: "taskId" | "agentId";
  readonly userId: PgColumn;
  readonly sectionId: PgColumn;
  readonly position: PgColumn;
  readonly addedAt: PgColumn;
  readonly subject: {
    readonly table: PgTable;
    readonly id: PgColumn;
    readonly organizationId: PgColumn;
  };
  readonly reachable: (userId: string) => SQL;
}

const ENTRY_KIND_SPEC: Record<SectionEntryKind, EntryKindSpec> = {
  [SECTION_ENTRY_KIND.TASK]: {
    entry: taskSectionEntry,
    subjectId: taskSectionEntry.taskId,
    subjectKey: "taskId",
    userId: taskSectionEntry.userId,
    sectionId: taskSectionEntry.sectionId,
    position: taskSectionEntry.position,
    addedAt: taskSectionEntry.addedAt,
    subject: { table: task, id: task.id, organizationId: task.organizationId },
    reachable: taskReachableBy,
  },
  [SECTION_ENTRY_KIND.AGENT]: {
    entry: agentSectionEntry,
    subjectId: agentSectionEntry.agentId,
    subjectKey: "agentId",
    userId: agentSectionEntry.userId,
    sectionId: agentSectionEntry.sectionId,
    position: agentSectionEntry.position,
    addedAt: agentSectionEntry.addedAt,
    subject: { table: agentTable, id: agentTable.id, organizationId: agentTable.organizationId },
    reachable: agentVisibleTo,
  },
};

const EntryRowSchema = Schema.Struct({
  subjectId: Schema.String,
  sectionId: Schema.String,
  position: Schema.NullOr(Schema.String),
  addedAt: InstantColumnSchema,
});

type EntryRow = typeof EntryRowSchema.Type;

const ENTRY_COLUMNS = (spec: EntryKindSpec) => ({
  subjectId: spec.subjectId,
  sectionId: spec.sectionId,
  position: spec.position,
  addedAt: spec.addedAt,
});

const EntryKeySchema = Schema.Struct({
  kind: EntryKindSchema,
  userId: Schema.String,
  subjectId: Schema.String,
});

const SECTION_COLUMNS = {
  id: taskSection.id,
  organizationId: taskSection.organizationId,
  title: taskSection.title,
  icon: taskSection.icon,
  position: taskSection.position,
  createdAt: taskSection.createdAt,
};

const SectionKeySchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

type Written = typeof TxidRowSchema.Type;

export function sectionReadableBy(userId: string): SQL | undefined {
  return and(
    eq(taskSection.userId, userId),
    workspaceReachableBy(userId, taskSection.organizationId),
  );
}

export function entryReadableBy(kind: SectionEntryKind, userId: string): SQL | undefined {
  const spec = ENTRY_KIND_SPEC[kind];

  return and(
    eq(spec.userId, userId),
    eq(spec.subject.organizationId, taskSection.organizationId),
    spec.reachable(userId),
  );
}

const findSections = SqlSchema.findAll({
  Request: Schema.String,
  Result: SectionRowSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(SECTION_COLUMNS)
        .from(taskSection)
        .where(sectionReadableBy(userId))
        .orderBy(asc(taskSection.createdAt), asc(taskSection.id)),
    ),
});

const findEntries = SqlSchema.findAll({
  Request: Schema.Struct({ kind: EntryKindSchema, userId: Schema.String }),
  Result: EntryRowSchema,
  execute: ({ kind, userId }) => {
    const spec = ENTRY_KIND_SPEC[kind];

    return Database.use((db) =>
      db
        .select(ENTRY_COLUMNS(spec))
        .from(spec.entry)
        .innerJoin(taskSection, eq(taskSection.id, spec.sectionId))
        .innerJoin(spec.subject.table, eq(spec.subject.id, spec.subjectId))
        .where(entryReadableBy(kind, userId))
        .orderBy(asc(spec.addedAt), asc(spec.subjectId)),
    );
  },
});

const findSection = SqlSchema.findOneOption({
  Request: SectionKeySchema,
  Result: SectionRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select(SECTION_COLUMNS)
        .from(taskSection)
        .where(
          and(
            eq(taskSection.id, id),
            eq(taskSection.userId, userId),
            workspaceReachableBy(userId, taskSection.organizationId),
          ),
        )
        .limit(1),
    ),
});

const findSectionTitled = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    title: Schema.String,
    exceptId: Schema.String,
  }),
  Result: SectionRowSchema,
  execute: ({ userId, organizationId, title, exceptId }) =>
    Database.use((db) =>
      db
        .select(SECTION_COLUMNS)
        .from(taskSection)
        .where(
          and(
            eq(taskSection.userId, userId),
            eq(taskSection.organizationId, organizationId),
            sql`lower(btrim(${taskSection.title})) = lower(btrim(${title}))`,
            ne(taskSection.id, exceptId),
          ),
        )
        .limit(1),
    ),
});

const countEntriesIn = SqlSchema.findAll({
  Request: SectionKeySchema,
  Result: Schema.Struct({ held: Schema.Number }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ held: count() })
        .from(taskSectionEntry)
        .where(and(eq(taskSectionEntry.userId, userId), eq(taskSectionEntry.sectionId, id))),
    ),
});

const countSections = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ held: Schema.Number }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ held: count() }).from(taskSection).where(eq(taskSection.userId, userId)),
    ),
});

const findSubjectIn = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...EntryKeySchema.fields, organizationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ kind, userId, subjectId, organizationId }) => {
    const { subject, reachable } = ENTRY_KIND_SPEC[kind];

    return Database.use((db) =>
      db
        .select({ id: subject.id })
        .from(subject.table)
        .where(
          and(
            eq(subject.id, subjectId),
            eq(subject.organizationId, organizationId),
            reachable(userId),
          ),
        )
        .limit(1),
    );
  },
});

const findEntry = SqlSchema.findOneOption({
  Request: EntryKeySchema,
  Result: EntryRowSchema,
  execute: ({ kind, userId, subjectId }) => {
    const spec = ENTRY_KIND_SPEC[kind];

    return Database.use((db) =>
      db
        .select(ENTRY_COLUMNS(spec))
        .from(spec.entry)
        .where(and(eq(spec.userId, userId), eq(spec.subjectId, subjectId)))
        .limit(1),
    );
  },
});

const insertSection = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    organizationId: Schema.String,
    title: Schema.String,
    icon: Schema.NullOr(taskSectionIconSchema),
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(taskSection)
        .values({
          id: write.id,
          userId: write.userId,
          organizationId: write.organizationId,
          title: write.title,
          icon: write.icon,
          createdAt: write.now,
        })
        .onConflictDoNothing()
        .returning(TXID_RETURNING),
    ),
});

const editSection = SqlSchema.findAll({
  Request: Schema.Struct({
    ...SectionKeySchema.fields,
    title: Schema.String,
    icon: Schema.NullOr(taskSectionIconSchema),
  }),
  Result: TxidRowSchema,
  execute: ({ userId, id, title, icon }) =>
    Database.use((db) =>
      db
        .update(taskSection)
        .set({ title, icon })
        .where(
          and(
            eq(taskSection.id, id),
            eq(taskSection.userId, userId),
            or(
              sql`${taskSection.title} is distinct from ${title}`,
              sql`${taskSection.icon} is distinct from ${icon === null ? null : JSON.stringify(icon)}::jsonb`,
            ),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const moveSection = SqlSchema.findAll({
  Request: Schema.Struct({ ...SectionKeySchema.fields, position: Schema.String }),
  Result: TxidRowSchema,
  execute: ({ userId, id, position }) =>
    Database.use((db) =>
      db
        .update(taskSection)
        .set({ position })
        .where(
          and(
            eq(taskSection.id, id),
            eq(taskSection.userId, userId),
            sql`${taskSection.position} is distinct from ${position}`,
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const deleteSection = SqlSchema.findAll({
  Request: SectionKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(taskSection)
        .where(and(eq(taskSection.id, id), eq(taskSection.userId, userId)))
        .returning(TXID_RETURNING),
    ),
});

const putEntry = SqlSchema.findAll({
  Request: Schema.Struct({
    ...EntryKeySchema.fields,
    sectionId: Schema.String,
    position: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: ({ kind, userId, subjectId, sectionId, position, now }) => {
    const spec = ENTRY_KIND_SPEC[kind];

    return Database.use((db) =>
      db
        .insert(spec.entry)
        .values({ userId, [spec.subjectKey]: subjectId, sectionId, position, addedAt: now })
        .onConflictDoUpdate({
          target: [spec.userId, spec.subjectId],
          set: { sectionId, position, addedAt: now },
        })
        .returning(TXID_RETURNING),
    );
  },
});

const placeEntry = SqlSchema.findAll({
  Request: Schema.Struct({ ...EntryKeySchema.fields, position: Schema.String }),
  Result: TxidRowSchema,
  execute: ({ kind, userId, subjectId, position }) => {
    const spec = ENTRY_KIND_SPEC[kind];

    return Database.use((db) =>
      db
        .update(spec.entry)
        .set({ position })
        .where(
          and(
            eq(spec.userId, userId),
            eq(spec.subjectId, subjectId),
            sql`${spec.position} is distinct from ${position}`,
          ),
        )
        .returning(TXID_RETURNING),
    );
  },
});

const deleteEntry = SqlSchema.findAll({
  Request: EntryKeySchema,
  Result: TxidRowSchema,
  execute: ({ kind, userId, subjectId }) => {
    const spec = ENTRY_KIND_SPEC[kind];

    return Database.use((db) =>
      db
        .delete(spec.entry)
        .where(and(eq(spec.userId, userId), eq(spec.subjectId, subjectId)))
        .returning(TXID_RETURNING),
    );
  },
});

type Applied = Option.Option<string | undefined>;

export class TaskSectionIdTaken extends Data.TaggedError("TaskSectionIdTaken") {}

export class TaskSectionTitleTaken extends Data.TaggedError("TaskSectionTitleTaken")<{
  readonly section: TaskSection;
}> {}

type SectionWriteEffect<A> = Effect.Effect<
  A,
  TaskStoreFailure | TaskSectionIdTaken | TaskSectionTitleTaken,
  DatabaseServices
>;

function done(rows: readonly Written[]): Applied {
  return Option.some(rows[0]?.txid);
}

const REFUSED: Applied = Option.none();

const UNCHANGED: Applied = Option.some(undefined);

function sectionOf(row: SectionRow): TaskSection {
  return {
    id: row.id,
    workspaceId: row.organizationId,
    title: row.title,
    ...(row.icon === null ? undefined : { icon: row.icon }),
    ...(row.position === null ? undefined : { position: row.position }),
    createdAt: row.createdAt.getTime(),
  };
}

function entryFieldsOf(row: EntryRow) {
  return {
    sectionId: row.sectionId,
    ...(row.position === null ? undefined : { position: row.position }),
    addedAt: row.addedAt.getTime(),
  };
}

function entryOf(row: EntryRow): TaskSectionEntry {
  return { taskId: row.subjectId, ...entryFieldsOf(row) };
}

function agentEntryOf(row: EntryRow): AgentSectionEntry {
  return { agentId: row.subjectId, ...entryFieldsOf(row) };
}

export function listTaskSections(userId: string): TaskStoreEffect<TaskSections> {
  return Effect.gen(function* () {
    const sections = yield* findSections(userId);
    const entries = yield* findEntries({ kind: SECTION_ENTRY_KIND.TASK, userId });
    const agentEntries = yield* findEntries({ kind: SECTION_ENTRY_KIND.AGENT, userId });

    return {
      sections: sections.map(sectionOf),
      entries: entries.map(entryOf),
      agentEntries: agentEntries.map(agentEntryOf),
    };
  });
}

function titleFree(
  userId: string,
  organizationId: string,
  title: string,
  exceptId: string,
): SectionWriteEffect<void> {
  return Effect.flatMap(
    findSectionTitled({ userId, organizationId, title, exceptId }),
    Option.match({
      onNone: () => Effect.void,
      onSome: (row) => Effect.fail(new TaskSectionTitleTaken({ section: sectionOf(row) })),
    }),
  );
}

function createSection(
  userId: string,
  write: Extract<TaskSectionWrite, { kind: typeof TASK_SECTION_WRITE.CREATE }>,
): SectionWriteEffect<Applied> {
  return Effect.gen(function* () {
    if (Option.isSome(yield* findSection({ userId, id: write.id }))) return UNCHANGED;

    if (!(yield* isWorkspaceMember(userId, write.workspaceId))) return REFUSED;
    yield* titleFree(userId, write.workspaceId, write.title, write.id);
    const [counted] = yield* countSections(userId);

    if (sectionsAtCap(counted?.held ?? 0)) return REFUSED;
    const now = yield* DateTime.nowAsDate;

    const written = yield* insertSection({
      id: write.id,
      userId,
      organizationId: write.workspaceId,
      title: write.title,
      icon: write.icon ?? null,
      now,
    });

    const own = Option.isSome(yield* findSection({ userId, id: write.id }));

    if (written.length > 0) return own ? done(written) : REFUSED;

    if (!own) return yield* new TaskSectionIdTaken();

    return UNCHANGED;
  });
}

function placeEntryOf(
  kind: SectionEntryKind,
  userId: string,
  subjectId: string,
  sectionId: string | null,
  position: string | undefined,
): TaskStoreEffect<Applied> {
  return Effect.gen(function* () {
    const key = { kind, userId, subjectId };

    if (sectionId === null) return done(yield* deleteEntry(key));
    const section = yield* findSection({ userId, id: sectionId });

    if (Option.isNone(section)) return REFUSED;
    const organizationId = section.value.organizationId;

    if (Option.isNone(yield* findSubjectIn({ ...key, organizationId }))) return REFUSED;
    const standing = yield* findEntry(key);

    if (Option.isSome(standing) && standing.value.sectionId === sectionId) {
      if (position === undefined) return UNCHANGED;

      return done(yield* placeEntry({ ...key, position }));
    }

    const now = yield* DateTime.nowAsDate;

    return done(yield* putEntry({ ...key, sectionId, position: position ?? null, now }));
  });
}

export interface DeletedTaskSection {
  readonly section: TaskSection;
  readonly returnedTasks: number;
  readonly txid: string | undefined;
}

function sectionTaken(
  userId: string,
  id: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<DeletedTaskSection>> {
  return Effect.gen(function* () {
    const found = yield* findSection({ userId, id });

    if (Option.isNone(found)) return Option.none();

    if (workspaceId !== undefined && found.value.organizationId !== workspaceId) {
      return Option.none();
    }

    const [entries] = yield* countEntriesIn({ userId, id });
    const [written] = yield* deleteSection({ userId, id });

    return Option.some({
      section: sectionOf(found.value),
      returnedTasks: entries?.held ?? 0,
      txid: written?.txid,
    });
  });
}

function applyWrite(userId: string, write: TaskSectionWrite): SectionWriteEffect<Applied> {
  switch (write.kind) {
    case TASK_SECTION_WRITE.CREATE:
      return createSection(userId, write);
    case TASK_SECTION_WRITE.EDIT:
      return Effect.gen(function* () {
        const found = yield* findSection({ userId, id: write.id });

        if (Option.isNone(found)) return REFUSED;
        yield* titleFree(userId, found.value.organizationId, write.title, write.id);

        return done(
          yield* editSection({ userId, id: write.id, title: write.title, icon: write.icon }),
        );
      });
    case TASK_SECTION_WRITE.MOVE:
      return Effect.gen(function* () {
        if (Option.isNone(yield* findSection({ userId, id: write.id }))) return REFUSED;

        return done(yield* moveSection({ userId, id: write.id, position: write.position }));
      });
    case TASK_SECTION_WRITE.DELETE:
      return Effect.map(sectionTaken(userId, write.id), (taken) =>
        Option.isNone(taken) ? UNCHANGED : Option.some(taken.value.txid),
      );
    case TASK_SECTION_WRITE.PLACE:
      return placeEntryOf(
        SECTION_ENTRY_KIND.TASK,
        userId,
        write.taskId,
        write.sectionId,
        write.position,
      );
    case TASK_SECTION_WRITE.PLACE_AGENT:
      return placeEntryOf(
        SECTION_ENTRY_KIND.AGENT,
        userId,
        write.agentId,
        write.sectionId,
        write.position,
      );
  }
}

export function writeTaskSections(
  userId: string,
  write: Exclude<
    TaskSectionWrite,
    { kind: typeof TASK_SECTION_WRITE.CREATE | typeof TASK_SECTION_WRITE.EDIT }
  >,
): TaskStoreEffect<Option.Option<TaskSectionsWritten>>;
export function writeTaskSections(
  userId: string,
  write: TaskSectionWrite,
): SectionWriteEffect<Option.Option<TaskSectionsWritten>>;
export function writeTaskSections(
  userId: string,
  write: TaskSectionWrite,
): SectionWriteEffect<Option.Option<TaskSectionsWritten>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAccount(userId))) return Option.none();
        const applied = yield* applyWrite(userId, write);

        if (Option.isNone(applied)) return Option.none();
        const sections = yield* listTaskSections(userId);
        const txid = applied.value;
        yield* writeReceiptKept;

        return Option.some(txid === undefined ? sections : { ...sections, txid });
      }),
    ),
  );
}

export function deleteTaskSectionIn(
  userId: string,
  workspaceId: string,
  id: string,
): TaskStoreEffect<Option.Option<DeletedTaskSection>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAccount(userId))) return Option.none();

        return yield* sectionTaken(userId, id, workspaceId);
      }),
    ),
  );
}
