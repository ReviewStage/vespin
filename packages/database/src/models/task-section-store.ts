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
import { and, asc, count, eq, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { task } from "../schemas/task.js";
import { sectionEntry, taskSection } from "../schemas/task-section.js";
import { SECTION_ENTRY_TARGET, type SectionEntryTargetKind } from "../storage-vocabulary.js";
import { lockAccount } from "./account-store.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";
import {
  agentVisibleTo,
  reachesWorkspace,
  taskReachableBy,
  workspaceReachableBy,
} from "./workspace-store.js";
import { writeReceiptKept } from "./write-receipts.js";

const SECTION_ROW_DECODERS = {
  icon: Schema.NullOr(taskSectionIconSchema),
};

type SectionRow = RowOf<typeof findSections>;

const EntryKindSchema = Schema.Literals(Object.values(SECTION_ENTRY_TARGET));

interface EntryTargetSpec {
  readonly table: PgTable;
  readonly id: PgColumn;
  readonly organizationId: PgColumn;
  readonly reachable: (userId: string) => SQL;
}

const ENTRY_TARGET_SPEC: Record<SectionEntryTargetKind, EntryTargetSpec> = {
  [SECTION_ENTRY_TARGET.TASK]: {
    table: task,
    id: task.id,
    organizationId: task.organizationId,
    reachable: taskReachableBy,
  },
  [SECTION_ENTRY_TARGET.AGENT]: {
    table: agentTable,
    id: agentTable.id,
    organizationId: agentTable.organizationId,
    reachable: agentVisibleTo,
  },
};

const ENTRY_ROW_DECODERS = {
  targetId: Schema.String,
  sectionId: Schema.String,
  position: Schema.NullOr(Schema.String),
  addedAt: InstantColumnSchema,
};

type EntryRow = RowOf<typeof findEntries>;

const ENTRY_COLUMNS = {
  targetId: sectionEntry.targetId,
  sectionId: sectionEntry.sectionId,
  position: sectionEntry.position,
  addedAt: sectionEntry.addedAt,
};

const EntryKeySchema = Schema.Struct({
  kind: EntryKindSchema,
  userId: Schema.String,
  targetId: Schema.String,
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

type EntryKey = typeof EntryKeySchema.Type;

type Written = typeof TxidRowSchema.Type;

function entryAt({ kind, userId, targetId }: EntryKey): SQL | undefined {
  return and(
    eq(sectionEntry.userId, userId),
    eq(sectionEntry.targetKind, kind),
    eq(sectionEntry.targetId, targetId),
  );
}

export function sectionReadableBy(userId: string): SQL | undefined {
  return and(
    eq(taskSection.userId, userId),
    workspaceReachableBy(userId, taskSection.organizationId),
  );
}

export function entryReadableBy(kind: SectionEntryTargetKind, userId: string): SQL | undefined {
  const target = ENTRY_TARGET_SPEC[kind];

  return and(
    eq(sectionEntry.userId, userId),
    eq(sectionEntry.targetKind, kind),
    eq(target.organizationId, taskSection.organizationId),
    target.reachable(userId),
  );
}

const findSections = findRows({
  Request: Schema.String,
  decode: SECTION_ROW_DECODERS,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select(SECTION_COLUMNS)
        .from(taskSection)
        .where(sectionReadableBy(userId))
        .orderBy(asc(taskSection.createdAt), asc(taskSection.id)),
    ),
});

const findEntries = findRows({
  Request: Schema.Struct({ kind: EntryKindSchema, userId: Schema.String }),
  decode: ENTRY_ROW_DECODERS,
  execute: ({ kind, userId }) => {
    const target = ENTRY_TARGET_SPEC[kind];

    return Database.use((db) =>
      db
        .select(ENTRY_COLUMNS)
        .from(sectionEntry)
        .innerJoin(taskSection, eq(taskSection.id, sectionEntry.sectionId))
        .innerJoin(target.table, eq(target.id, sectionEntry.targetId))
        .where(entryReadableBy(kind, userId))
        .orderBy(asc(sectionEntry.addedAt), asc(sectionEntry.targetId)),
    );
  },
});

const findSection = findRowOption({
  Request: SectionKeySchema,
  decode: SECTION_ROW_DECODERS,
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

const countEntriesIn = SqlSchema.findAll({
  Request: SectionKeySchema,
  Result: Schema.Struct({ held: Schema.Number }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select({ held: count() })
        .from(sectionEntry)
        .where(
          and(
            eq(sectionEntry.userId, userId),
            eq(sectionEntry.targetKind, SECTION_ENTRY_TARGET.TASK),
            eq(sectionEntry.sectionId, id),
          ),
        ),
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

const lockTargetIn = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...EntryKeySchema.fields, organizationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ kind, userId, targetId, organizationId }) => {
    const target = ENTRY_TARGET_SPEC[kind];

    return Database.use((db) =>
      db
        .select({ id: target.id })
        .from(target.table)
        .where(
          and(
            eq(target.id, targetId),
            eq(target.organizationId, organizationId),
            target.reachable(userId),
          ),
        )
        .limit(1)
        .for("key share"),
    );
  },
});

const findEntry = findRowOption({
  Request: EntryKeySchema,
  decode: ENTRY_ROW_DECODERS,
  execute: (key) =>
    Database.use((db) => db.select(ENTRY_COLUMNS).from(sectionEntry).where(entryAt(key)).limit(1)),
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
    icon: Schema.UndefinedOr(Schema.NullOr(taskSectionIconSchema)),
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
              icon === undefined
                ? undefined
                : sql`${taskSection.icon} is distinct from ${icon === null ? null : JSON.stringify(icon)}::jsonb`,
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
  execute: ({ kind, userId, targetId, sectionId, position, now }) =>
    Database.use((db) =>
      db
        .insert(sectionEntry)
        .values({ userId, targetKind: kind, targetId, sectionId, position, addedAt: now })
        .onConflictDoUpdate({
          target: [sectionEntry.userId, sectionEntry.targetKind, sectionEntry.targetId],
          set: { sectionId, position, addedAt: now },
        })
        .returning(TXID_RETURNING),
    ),
});

const placeEntry = SqlSchema.findAll({
  Request: Schema.Struct({ ...EntryKeySchema.fields, position: Schema.String }),
  Result: TxidRowSchema,
  execute: ({ position, ...key }) =>
    Database.use((db) =>
      db
        .update(sectionEntry)
        .set({ position })
        .where(and(entryAt(key), sql`${sectionEntry.position} is distinct from ${position}`))
        .returning(TXID_RETURNING),
    ),
});

const deleteEntry = SqlSchema.findAll({
  Request: EntryKeySchema,
  Result: TxidRowSchema,
  execute: (key) =>
    Database.use((db) => db.delete(sectionEntry).where(entryAt(key)).returning(TXID_RETURNING)),
});

type Applied = Option.Option<string | undefined>;

export class TaskSectionIdTaken extends Data.TaggedError("TaskSectionIdTaken") {}

type SectionCreateEffect<A> = Effect.Effect<
  A,
  TaskStoreFailure | TaskSectionIdTaken,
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
  return { taskId: row.targetId, ...entryFieldsOf(row) };
}

function agentEntryOf(row: EntryRow): AgentSectionEntry {
  return { agentId: row.targetId, ...entryFieldsOf(row) };
}

export function listTaskSections(db: MemberDatabase): TaskStoreEffect<TaskSections> {
  return Effect.gen(function* () {
    const sections = yield* findSections(db.userId);
    const entries = yield* findEntries({ kind: SECTION_ENTRY_TARGET.TASK, userId: db.userId });

    const agentEntries = yield* findEntries({
      kind: SECTION_ENTRY_TARGET.AGENT,
      userId: db.userId,
    });

    return {
      sections: sections.map(sectionOf),
      entries: entries.map(entryOf),
      agentEntries: agentEntries.map(agentEntryOf),
    };
  });
}

function createSection(
  db: MemberDatabase,
  write: Extract<TaskSectionWrite, { kind: typeof TASK_SECTION_WRITE.CREATE }>,
): SectionCreateEffect<Applied> {
  return Effect.gen(function* () {
    if (Option.isSome(yield* findSection({ userId: db.userId, id: write.id }))) return UNCHANGED;

    if (!(yield* reachesWorkspace(db, write.workspaceId))) return REFUSED;
    const [counted] = yield* countSections(db.userId);

    if (sectionsAtCap(counted?.held ?? 0)) return REFUSED;
    const now = yield* DateTime.nowAsDate;

    const written = yield* insertSection({
      id: write.id,
      userId: db.userId,
      organizationId: write.workspaceId,
      title: write.title,
      icon: write.icon ?? null,
      now,
    });

    const own = Option.isSome(yield* findSection({ userId: db.userId, id: write.id }));

    if (written.length > 0) return own ? done(written) : REFUSED;

    if (!own) return yield* new TaskSectionIdTaken();

    return UNCHANGED;
  });
}

function placeEntryOf(
  kind: SectionEntryTargetKind,
  db: MemberDatabase,
  targetId: string,
  sectionId: string | null,
  position: string | undefined,
): TaskStoreEffect<Applied> {
  return Effect.gen(function* () {
    const key = { kind, userId: db.userId, targetId };

    if (sectionId === null) return done(yield* deleteEntry(key));
    const section = yield* findSection({ userId: db.userId, id: sectionId });

    if (Option.isNone(section)) return REFUSED;
    const organizationId = section.value.organizationId;

    if (Option.isNone(yield* lockTargetIn({ ...key, organizationId }))) return REFUSED;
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
  db: MemberDatabase,
  id: string,
  workspaceId?: string,
): TaskStoreEffect<Option.Option<DeletedTaskSection>> {
  return Effect.gen(function* () {
    const found = yield* findSection({ userId: db.userId, id });

    if (Option.isNone(found)) return Option.none();

    if (workspaceId !== undefined && found.value.organizationId !== workspaceId) {
      return Option.none();
    }

    const [entries] = yield* countEntriesIn({ userId: db.userId, id });
    const [written] = yield* deleteSection({ userId: db.userId, id });

    return Option.some({
      section: sectionOf(found.value),
      returnedTasks: entries?.held ?? 0,
      txid: written?.txid,
    });
  });
}

function applyWrite(db: MemberDatabase, write: TaskSectionWrite): SectionCreateEffect<Applied> {
  switch (write.kind) {
    case TASK_SECTION_WRITE.CREATE:
      return createSection(db, write);
    case TASK_SECTION_WRITE.EDIT:
      return Effect.gen(function* () {
        if (Option.isNone(yield* findSection({ userId: db.userId, id: write.id }))) return REFUSED;

        return done(
          yield* editSection({
            userId: db.userId,
            id: write.id,
            title: write.title,
            icon: write.icon,
          }),
        );
      });
    case TASK_SECTION_WRITE.MOVE:
      return Effect.gen(function* () {
        if (Option.isNone(yield* findSection({ userId: db.userId, id: write.id }))) return REFUSED;

        return done(
          yield* moveSection({ userId: db.userId, id: write.id, position: write.position }),
        );
      });
    case TASK_SECTION_WRITE.DELETE:
      return Effect.map(sectionTaken(db, write.id), (taken) =>
        Option.isNone(taken) ? UNCHANGED : Option.some(taken.value.txid),
      );
    case TASK_SECTION_WRITE.PLACE:
      return placeEntryOf(
        SECTION_ENTRY_TARGET.TASK,
        db,
        write.taskId,
        write.sectionId,
        write.position,
      );
    case TASK_SECTION_WRITE.PLACE_AGENT:
      return placeEntryOf(
        SECTION_ENTRY_TARGET.AGENT,
        db,
        write.agentId,
        write.sectionId,
        write.position,
      );
  }
}

export function writeTaskSections(
  db: MemberDatabase,
  write: Exclude<TaskSectionWrite, { kind: typeof TASK_SECTION_WRITE.CREATE }>,
): TaskStoreEffect<Option.Option<TaskSectionsWritten>>;
export function writeTaskSections(
  db: MemberDatabase,
  write: TaskSectionWrite,
): SectionCreateEffect<Option.Option<TaskSectionsWritten>>;
export function writeTaskSections(
  db: MemberDatabase,
  write: TaskSectionWrite,
): SectionCreateEffect<Option.Option<TaskSectionsWritten>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAccount(db.userId))) return Option.none();
        const applied = yield* applyWrite(db, write);

        if (Option.isNone(applied)) return Option.none();
        const sections = yield* listTaskSections(db);
        const txid = applied.value;
        yield* writeReceiptKept;

        return Option.some(txid === undefined ? sections : { ...sections, txid });
      }),
    ),
  );
}

export function deleteTaskSectionIn(
  db: MemberDatabase,
  workspaceId: string,
  id: string,
): TaskStoreEffect<Option.Option<DeletedTaskSection>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAccount(db.userId))) return Option.none();

        return yield* sectionTaken(db, id, workspaceId);
      }),
    ),
  );
}
