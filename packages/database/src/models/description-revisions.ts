import {
  type AgentEditTaken,
  type DescriptionAgentEdit,
  descriptionAgentEditSchema,
  withAgentEdit,
} from "@repo/features/description-notes";
import {
  type DescriptionSectionWriter,
  type DescriptionSectionWriterWho,
  sectionWritersOf,
} from "@repo/features/description-sections";
import {
  DESCRIPTION_ACTOR,
  type Description,
  type DescriptionEditor,
  type DescriptionLastEdit,
  type DescriptionRevisionAnswer,
  type TaskOrigin,
  UNKNOWN_AGENT_LABEL,
} from "@repo/features/task-wire";
import { withVia } from "@repo/features/write-via";
import { and, desc, eq, inArray } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { oauthClient, user } from "../schemas/auth.js";
import { descriptionRevision } from "../schemas/task.js";

export const DESCRIPTION_REVISION = {
  JOIN_WITHIN_MS: 10 * 60_000,
  SECTION_HISTORY: 50,
} as const;

export type DescriptionWriter =
  | { readonly actor: typeof DESCRIPTION_ACTOR.AGENT; readonly agentId: string }
  | { readonly actor: typeof DESCRIPTION_ACTOR.DEVELOPER; readonly restoredFrom?: number };

export interface DescriptionSaveRecord {
  readonly taskId: string;
  readonly writer: DescriptionWriter | TaskOrigin;
  readonly userId: string;
  readonly before: string;
  readonly after: string;
  readonly changes: number;
  readonly savedBefore: Option.Option<Date>;
  readonly viaClientId?: string | undefined;
  readonly agentEdit?: AgentEditTaken | undefined;
}

type RevisionRow = RowOf<typeof findNewestRevision>;

export interface RecordedRevision {
  readonly seq: number;
  readonly txid: string;
}

const AgentEditsColumnSchema = Schema.NullOr(Schema.Array(descriptionAgentEditSchema));

const findNewestRevision = findRowOption({
  Request: Schema.String,
  decode: { agentEdits: AgentEditsColumnSchema },
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({
          seq: descriptionRevision.seq,
          actor: descriptionRevision.actor,
          userId: descriptionRevision.userId,
          agentId: descriptionRevision.agentId,
          viaClientId: descriptionRevision.viaClientId,
          changes: descriptionRevision.changes,
          at: descriptionRevision.at,
          restoredFrom: descriptionRevision.restoredFrom,
          agentEdits: descriptionRevision.agentEdits,
        })
        .from(descriptionRevision)
        .where(eq(descriptionRevision.taskId, taskId))
        .orderBy(desc(descriptionRevision.seq))
        .limit(1),
    ),
});

const insertRevision = SqlSchema.findOne({
  Request: Schema.Struct({
    taskId: Schema.String,
    seq: Schema.Number,
    actor: Schema.Literals(Object.values(DESCRIPTION_ACTOR)),
    userId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
    viaClientId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    description: Schema.String,
    changes: Schema.Number,
    startedAt: Schema.Date,
    at: Schema.Date,
    restoredFrom: Schema.NullOr(Schema.Number),
    agentEdits: AgentEditsColumnSchema,
  }),
  Result: TxidRowSchema,
  execute: (revision) =>
    Database.use((db) => db.insert(descriptionRevision).values(revision).returning(TXID_RETURNING)),
});

const moveRevisionOn = SqlSchema.findOne({
  Request: Schema.Struct({
    taskId: Schema.String,
    seq: Schema.Number,
    description: Schema.String,
    changes: Schema.Number,
    at: Schema.Date,
    agentEdits: AgentEditsColumnSchema,
  }),
  Result: TxidRowSchema,
  execute: ({ taskId, seq, ...moved }) =>
    Database.use((db) =>
      db
        .update(descriptionRevision)
        .set(moved)
        .where(and(eq(descriptionRevision.taskId, taskId), eq(descriptionRevision.seq, seq)))
        .returning(TXID_RETURNING),
    ),
});

const journalOnRevision = SqlSchema.void({
  Request: Schema.Struct({
    taskId: Schema.String,
    seq: Schema.Number,
    agentEdits: Schema.Array(descriptionAgentEditSchema),
  }),
  execute: ({ taskId, seq, agentEdits }) =>
    Database.use((db) =>
      db
        .update(descriptionRevision)
        .set({ agentEdits })
        .where(and(eq(descriptionRevision.taskId, taskId), eq(descriptionRevision.seq, seq))),
    ),
});

const findLastEdit = findRowOption({
  Request: Schema.String,
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({
          actor: descriptionRevision.actor,
          editorId: user.id,
          editorName: user.name,
          at: descriptionRevision.at,
          agentId: descriptionRevision.agentId,
          agentModel: agentTable.model,
          agentTitle: agentTable.title,
          viaClientId: descriptionRevision.viaClientId,
          viaName: oauthClient.name,
        })
        .from(descriptionRevision)
        .leftJoin(agentTable, eq(agentTable.id, descriptionRevision.agentId))
        .leftJoin(user, eq(user.id, descriptionRevision.userId))
        .leftJoin(oauthClient, eq(oauthClient.clientId, descriptionRevision.viaClientId))
        .where(eq(descriptionRevision.taskId, taskId))
        .orderBy(desc(descriptionRevision.seq))
        .limit(1),
    ),
});

type LastEditRow = RowOf<typeof findLastEdit>;

const findRevisionContents = findRows({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    taskId: Schema.String,
    seqs: Schema.Array(Schema.Number),
  }),
  execute: ({ db, taskId, seqs }) =>
    db.selectDescriptionRevisions(
      {
        seq: descriptionRevision.seq,
        description: descriptionRevision.description,
      },
      and(eq(descriptionRevision.taskId, taskId), inArray(descriptionRevision.seq, [...seqs])),
    ),
});

type SectionRevisionRow = RowOf<typeof findSectionRevisions>;

const findSectionRevisions = findRows({
  Request: Schema.String,
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({
          actor: descriptionRevision.actor,
          editorId: user.id,
          editorName: user.name,
          agentId: descriptionRevision.agentId,
          at: descriptionRevision.at,
          description: descriptionRevision.description,
        })
        .from(descriptionRevision)
        .leftJoin(user, eq(user.id, descriptionRevision.userId))
        .where(eq(descriptionRevision.taskId, taskId))
        .orderBy(desc(descriptionRevision.seq))
        .limit(DESCRIPTION_REVISION.SECTION_HISTORY + 1),
    ),
});

function editorOf(row: { readonly editorId: string | null; readonly editorName: string | null }): {
  readonly by?: DescriptionEditor;
} {
  return row.editorId === null || row.editorName === null
    ? {}
    : { by: { userId: row.editorId, name: row.editorName } };
}

function lastEditOf(row: LastEditRow): DescriptionLastEdit {
  const { by } = editorOf(row);

  return {
    actor: row.actor,
    ...(by === undefined ? undefined : withVia({ by }, row)),
    ...(row.actor === DESCRIPTION_ACTOR.AGENT
      ? { label: row.agentTitle ?? row.agentModel ?? UNKNOWN_AGENT_LABEL }
      : undefined),
    ...(row.agentId === null ? undefined : { agentId: row.agentId }),
    at: row.at.getTime(),
    duringCall: false,
  };
}

function memberOf(record: DescriptionSaveRecord): string | null {
  return record.writer.actor === DESCRIPTION_ACTOR.AGENT ? null : record.userId;
}

function agentOf(writer: DescriptionSaveRecord["writer"]): string | null {
  return writer.actor === DESCRIPTION_ACTOR.AGENT ? (writer.agentId ?? null) : null;
}

function viaOf(record: DescriptionSaveRecord): string | null {
  return record.writer.actor === DESCRIPTION_ACTOR.DEVELOPER ? (record.viaClientId ?? null) : null;
}

function restoredOf(writer: DescriptionSaveRecord["writer"]): number | null {
  return writer.actor === DESCRIPTION_ACTOR.DEVELOPER ? (writer.restoredFrom ?? null) : null;
}

function joins(newest: RevisionRow, record: DescriptionSaveRecord, now: Date): boolean {
  const { writer } = record;

  return (
    newest.restoredFrom === null &&
    restoredOf(writer) === null &&
    newest.actor === writer.actor &&
    newest.userId === memberOf(record) &&
    newest.agentId === agentOf(writer) &&
    newest.viaClientId === viaOf(record) &&
    now.getTime() - newest.at.getTime() <= DESCRIPTION_REVISION.JOIN_WITHIN_MS
  );
}

function journaled(
  journal: readonly DescriptionAgentEdit[] | null,
  edit: AgentEditTaken | undefined,
): readonly DescriptionAgentEdit[] | null {
  return edit === undefined ? journal : withAgentEdit(journal ?? [], edit);
}

function recordEarlier(
  record: DescriptionSaveRecord,
): Effect.Effect<number, StoreFailure, DatabaseServices> {
  return Option.match(record.savedBefore, {
    onNone: () => Effect.succeed(0),
    onSome: (at) =>
      Effect.as(
        insertRevision({
          taskId: record.taskId,
          seq: 1,
          actor: DESCRIPTION_ACTOR.EARLIER,
          userId: null,
          agentId: null,
          description: record.before,
          changes: 0,
          startedAt: at,
          at,
          restoredFrom: null,
          agentEdits: null,
        }).pipe(Effect.catchTag("NoSuchElementError", Effect.die)),
        1,
      ),
  });
}

function writerOf(row: SectionRevisionRow): DescriptionSectionWriterWho {
  return {
    actor: row.actor,
    ...editorOf(row),
    ...(row.agentId === null ? undefined : { agentId: row.agentId }),
  };
}

export function recordRevision(
  record: DescriptionSaveRecord,
): Effect.Effect<RecordedRevision, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const { writer, after } = record;
    const newest = yield* findNewestRevision(record.taskId);

    if (Option.isSome(newest) && joins(newest.value, record, now)) {
      const moved = yield* moveRevisionOn({
        taskId: record.taskId,
        seq: newest.value.seq,
        description: after,
        changes: newest.value.changes + record.changes,
        at: now,
        agentEdits: journaled(newest.value.agentEdits, record.agentEdit),
      }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

      return { seq: newest.value.seq, txid: moved.txid };
    }

    const last = Option.isSome(newest) ? newest.value.seq : yield* recordEarlier(record);

    const seq = last + 1;

    const inserted = yield* insertRevision({
      taskId: record.taskId,
      seq,
      actor: writer.actor,
      userId: memberOf(record),
      agentId: agentOf(writer),
      viaClientId: viaOf(record),
      description: after,
      changes: record.changes,
      startedAt: now,
      at: now,
      restoredFrom: restoredOf(writer),
      agentEdits: journaled(null, record.agentEdit),
    }).pipe(Effect.catchTag("NoSuchElementError", Effect.die));

    return { seq, txid: inserted.txid };
  });
}

export function journalUnmovedEdit(
  taskId: string,
  edit: AgentEditTaken,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.flatMap(
    findNewestRevision(taskId),
    Option.match({
      onNone: () => Effect.void,
      onSome: ({ seq, agentEdits }) =>
        journalOnRevision({ taskId, seq, agentEdits: withAgentEdit(agentEdits ?? [], edit) }),
    }),
  );
}

export function readLastEdit(
  taskId: string,
): Effect.Effect<Option.Option<DescriptionLastEdit>, StoreFailure, DatabaseServices> {
  return Effect.map(findLastEdit(taskId), Option.map(lastEditOf));
}

export function readSectionWriters(
  taskId: string,
): Effect.Effect<readonly DescriptionSectionWriter[], StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const rows = [...(yield* findSectionRevisions(taskId))].reverse();
    const first = rows[0];

    if (first === undefined) return [];

    const fromStart =
      rows.length <= DESCRIPTION_REVISION.SECTION_HISTORY &&
      first.actor !== DESCRIPTION_ACTOR.EARLIER;

    const base = fromStart ? "" : first.description;
    const written = fromStart ? rows : rows.slice(1);

    return sectionWritersOf(
      base,
      written.map((row) => ({ text: row.description, who: writerOf(row), at: row.at.getTime() })),
    );
  });
}

export function readRevisionContent(
  db: MemberDatabase,
  taskId: string,
  seq: number,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(findRevisionContents({ db, taskId, seqs: [seq] }), (rows) =>
    Option.map(Option.fromNullishOr(rows[0]), (row) => row.description),
  );
}

export function readRevision(
  db: MemberDatabase,
  taskId: string,
  seq: number,
): Effect.Effect<
  Option.Option<DescriptionRevisionAnswer["revision"]>,
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(findRevisionContents({ db, taskId, seqs: [seq - 1, seq] }), (rows) => {
    const documentAt = (at: number): Description | null => {
      const row = rows.find((each) => each.seq === at);

      return row === undefined ? null : { body: row.description, assumptions: [] };
    };

    const document = documentAt(seq);

    return document === null
      ? Option.none()
      : Option.some({ seq, description: document, previous: documentAt(seq - 1) });
  });
}
