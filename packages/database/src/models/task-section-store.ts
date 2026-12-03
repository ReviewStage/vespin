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
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { task } from "../schemas/task.js";
import { agentSectionEntry, taskSection, taskSectionEntry } from "../schemas/task-section.js";
import { InstantColumnSchema } from "./columns.js";
import type { TaskStoreEffect } from "./task-store.js";
import {
  agentVisibleTo,
  isWorkspaceMember,
  taskReachableBy,
  workspaceReachableBy,
} from "./workspace-store.js";

/**
 * task-section-store.ts -- the sections an account made in its sidebars and the tasks it keeps in them, read and written for `/api/task-sections`.
 *
 * Every function is an effect over the ambient `SqlClient`, keyed by the
 * account, so no account reads or moves another's sections. A section is
 * read only while the account is a member of its workspace, and an entry
 * only while the account still reaches its task in that same workspace, so
 * a task moved to another workspace leaves its section without a write.
 * An agent, a Manager as the sidebar draws it beside the tasks, is kept in
 * a section the same way, read while the account may see the agent
 * (`agentVisibleTo`) in its section's own workspace.
 * Every write runs under a lock on the account's own row, so two Macs
 * writing at once land one after the other and neither slips past the
 * bound, and answers the whole as it then stands, or nothing where it was
 * refused, with nothing written.
 */

const SectionRowSchema = Schema.Struct({
  id: Schema.String,
  organizationId: Schema.String,
  title: Schema.String,
  icon: Schema.NullOr(taskSectionIconSchema),
  position: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
});

type SectionRow = typeof SectionRowSchema.Type;

/** The two kinds of thing an account keeps in a section: a task, and an agent (a Manager as the sidebar draws it). */
export const SECTION_ENTRY_KIND = { TASK: "task", AGENT: "agent" } as const;

export type SectionEntryKind = (typeof SECTION_ENTRY_KIND)[keyof typeof SECTION_ENTRY_KIND];

const EntryKindSchema = Schema.Literals(Object.values(SECTION_ENTRY_KIND));

/**
 * Where one kind's entries and the things they name live. The two entry
 * tables share every column but the one naming the thing kept, and the two
 * kinds differ only in how an account reaches that thing, so every
 * statement below reads this, never a table of its own.
 */
interface EntryKindSpec {
  readonly entry: PgTable;
  /** The entry table's column naming the thing kept, and the key a row is written under for it. */
  readonly subjectId: PgColumn;
  readonly subjectKey: "taskId" | "agentId";
  readonly userId: PgColumn;
  readonly sectionId: PgColumn;
  readonly position: PgColumn;
  readonly addedAt: PgColumn;
  /** The thing kept, its id, and the workspace it stands in. */
  readonly subject: {
    readonly table: PgTable;
    readonly id: PgColumn;
    readonly organizationId: PgColumn;
  };
  /** The condition that the account may still see the thing kept. */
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

/** An entry's row, of either kind: the thing kept, the section it stands in, and where. */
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

/** The condition that a section is the account's own, in a workspace it is still a member of. */
export function sectionReadableBy(userId: string): SQL | undefined {
  return and(
    eq(taskSection.userId, userId),
    workspaceReachableBy(userId, taskSection.organizationId),
  );
}

/**
 * The condition that an entry of a kind is the account's own, whose thing it
 * still reaches in its section's own workspace. A statement joins the
 * section and the thing kept to the entry table beside it.
 */
export function entryReadableBy(kind: SectionEntryKind, userId: string): SQL | undefined {
  const spec = ENTRY_KIND_SPEC[kind];

  return and(
    eq(spec.userId, userId),
    eq(spec.subject.organizationId, taskSection.organizationId),
    spec.reachable(userId),
  );
}

/** The account's sections in the workspaces it is a member of. */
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

/** The account's entries of a kind whose thing it still reaches in its section's own workspace. */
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

/** One of the account's own sections in a workspace it is a member of; nothing for any other id. */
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

/** How many of the account's entries stand in one of its sections. */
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

/** How many sections the account keeps, in every workspace. */
const countSections = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ held: Schema.Number }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ held: count() }).from(taskSection).where(eq(taskSection.userId, userId)),
    ),
});

/** The account's row, held for the transaction, which is what serializes one account's writes; nothing for an account gone. */
const lockAccount = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update"),
    ),
});

/** The thing of a kind under this id, where the account may see it in the workspace given; nothing otherwise. */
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

/** The account's entry for a thing of a kind, whichever section it names. */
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

/** A section given a new title and icon; no row where it already had them. */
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

/** A section stood at a new place among the others; no row where it already stood there. */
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

/** The thing of a kind in a section from now, at the place given or by its instant; an entry standing elsewhere moves here. */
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

/** The entry given a new place in the section it already stands in, its instant kept; no row where it already stood there. */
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

/** What one write did: refused, with nothing written, or done, in the transaction it changed rows in, none where it changed none. */
type Applied = Option.Option<string | undefined>;

/** A write done, in the transaction its statement's rows name. */
function done(rows: readonly Written[]): Applied {
  return Option.some(rows[0]?.txid);
}

const REFUSED: Applied = Option.none();

/** A write done that changed no row. */
const UNCHANGED: Applied = Option.some(undefined);

/** A section's row as the wire reads it: an icon and a place only where they stand. */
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

/** An entry's row as the wire reads it, without the key naming the thing kept. */
function entryFieldsOf(row: EntryRow) {
  return {
    sectionId: row.sectionId,
    ...(row.position === null ? undefined : { position: row.position }),
    addedAt: row.addedAt.getTime(),
  };
}

/** A task entry's row as the wire reads it. */
function entryOf(row: EntryRow): TaskSectionEntry {
  return { taskId: row.subjectId, ...entryFieldsOf(row) };
}

/** An agent entry's row as the wire reads it. */
function agentEntryOf(row: EntryRow): AgentSectionEntry {
  return { agentId: row.subjectId, ...entryFieldsOf(row) };
}

/** The account's sections, oldest made first, and the tasks and agents it keeps in them. */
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

/** Makes a section, in a workspace the account is a member of and under the bound; one made under this id already is made again as nothing. */
function createSection(
  userId: string,
  write: Extract<TaskSectionWrite, { kind: typeof TASK_SECTION_WRITE.CREATE }>,
): TaskStoreEffect<Applied> {
  return Effect.gen(function* () {
    if (Option.isSome(yield* findSection({ userId, id: write.id }))) return UNCHANGED;

    if (!(yield* isWorkspaceMember(userId, write.workspaceId))) return REFUSED;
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

    // Note that an id another account's section holds is written as nothing, so it is read back rather than trusted.
    return Option.isSome(yield* findSection({ userId, id: write.id })) ? done(written) : REFUSED;
  });
}

/**
 * Puts a task or an agent in one of the account's sections, at the place
 * given, or in none; nothing where the section is not the account's or the
 * thing is not one it may see in the section's workspace. One already in the
 * section keeps the instant it was put there and only moves.
 */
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

/** A section a delete took away, how many of the account's tasks went back under Tasks with it, and the transaction it went in. */
export interface DeletedTaskSection {
  readonly section: TaskSection;
  readonly returnedTasks: number;
  readonly txid: string | undefined;
}

/**
 * Every delete of a section, the sidebar's and an agent's alike: the
 * account's section read, held to the workspace where one is given, its
 * entries counted, and the section deleted, under the caller's lock.
 * Nothing where the account keeps no such section there, with nothing written.
 */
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

/** Runs one write; none where it was refused. */
function applyWrite(userId: string, write: TaskSectionWrite): TaskStoreEffect<Applied> {
  switch (write.kind) {
    case TASK_SECTION_WRITE.CREATE:
      return createSection(userId, write);
    case TASK_SECTION_WRITE.EDIT:
      return Effect.gen(function* () {
        if (Option.isNone(yield* findSection({ userId, id: write.id }))) return REFUSED;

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
      // Deleting a section already gone moves nothing, so it is no refusal.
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

/**
 * Runs one write of the account's sections and answers them all as they
 * then stand, with the transaction the write changed rows in; nothing where
 * the write was refused, or the account is gone, with nothing written. A
 * write that changed no row, such as a section given the title it had,
 * answers no transaction, so a follower has nothing to wait for.
 */
export function writeTaskSections(
  userId: string,
  write: TaskSectionWrite,
): TaskStoreEffect<Option.Option<TaskSectionsWritten>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockAccount(userId))) return Option.none();
        const applied = yield* applyWrite(userId, write);

        if (Option.isNone(applied)) return Option.none();
        const sections = yield* listTaskSections(userId);
        const txid = applied.value;

        return Option.some(txid === undefined ? sections : { ...sections, txid });
      }),
    ),
  );
}

/**
 * Deletes one of the account's sections of the workspace given, under the
 * same lock every write takes, as the sidebar's delete does
 * (`sectionTaken`), and answers what it took away as it read it there.
 * Nothing where the account keeps no such section in that workspace, the
 * account is gone, or another write deleted it first, with nothing written.
 */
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
